import { Types, type QueryFilter } from 'mongoose';
import { AppError } from '../../utils/app-error.js';
import { createWorkingKeyCheck } from '../ai-keys/working-key.js';
import { assertCanShare } from '../communities/community-access.js';
import { createJob, getJob, type JobView } from '../jobs/jobs.service.js';
import {
  AI_KEY_REQUIRED_MESSAGE,
  EXTRACTION_ERROR_MESSAGES,
  EXTRACTION_LIMIT_REACHED_MESSAGE,
  POST_NOT_PUBLIC_MESSAGE,
} from './extraction.messages.js';
import {
  ExtractionTask,
  type ExtractionAudience,
  type ExtractionErrorCode,
  type ExtractionOrigin,
  type ExtractionStage,
  type ExtractionStatus,
  type ICapturedPost,
  type IExtractionTask,
} from './extraction.model.js';
import type { ConfirmExtractionInput, PendingQuery } from './extraction.validation.js';
import {
  countTasksInLast24h,
  createExtensionPostsService,
  failStaleTasks,
  findUnexpiredTask,
  toTaskView,
  type BatchResult,
  type PendingResult,
  type StoredTask,
} from './extension-posts.service.js';
import { checkUrl } from './url-guard.js';

/** The API's only way to reach the worker. The payload is the task id and nothing else. */
export interface ExtractionQueue {
  enqueue(taskId: string, options?: { background?: boolean; retry?: number }): Promise<void>;
}

export interface ExtractionLimits {
  maxActivePerUser: number;
  maxTasksPerUserPerDay: number;
}

export interface ExtractionServiceOptions {
  /** `null` when Redis is not configured: submitting answers 503, everything else still works. */
  queue: ExtractionQueue | null;
  /** Opens the users' Gemini keys. `null` when it is not set: submitting answers 503. */
  encryptionSecret: string | null;
  limits: ExtractionLimits;
  /** Added to the built-in restricted domains; can never shorten them. */
  extraRestrictedDomains: readonly string[];
  /** Widens the allowed ports. Tests only (a local fixture server); production leaves it unset. */
  allowedPorts?: ReadonlySet<string>;
  /** Accept LinkedIn job and post pages, which the worker reads through its fallback. */
  allowLinkedIn: boolean;
  /** An unfinished task older than this is reported as timed out. */
  staleAfterMs: number;
  now: () => Date;
}

export const DEFAULT_EXTRACTION_LIMITS: ExtractionLimits = {
  maxActivePerUser: 2,
  maxTasksPerUserPerDay: 50,
};
export const DEFAULT_STALE_AFTER_MS = 5 * 60 * 1000;

export interface ExtractionTaskView {
  id: string;
  sourceUrl: string | null;
  finalUrl: string | null;
  status: ExtractionStatus;
  stage: ExtractionStage;
  extractedData: Record<string, unknown> | null;
  error: { code: ExtractionErrorCode; message: string } | null;
  jobId: string | null;
  origin: ExtractionOrigin;
  audience: ExtractionAudience;
  captured: ICapturedPost | null;
  createdAt: Date;
  updatedAt: Date;
  expiresAt: Date;
}

const UNFINISHED: ExtractionStatus[] = ['QUEUED', 'PROCESSING'];
const DUPLICATE_KEY_ERROR = 11000;

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === DUPLICATE_KEY_ERROR;
}

export function createExtractionService(options: ExtractionServiceOptions) {
  const { queue, encryptionSecret, limits, now, staleAfterMs } = options;
  const hasWorkingKey = createWorkingKeyCheck(encryptionSecret);
  const extensionPosts = createExtensionPostsService({
    queue,
    encryptionSecret,
    hasWorkingKey,
    limits,
    extraRestrictedDomains: options.extraRestrictedDomains,
    allowedPorts: options.allowedPorts,
    allowLinkedIn: options.allowLinkedIn,
    now,
    staleAfterMs,
  });

  /** Expiry is enforced here on every read; MongoDB's TTL deletion is only clean-up. */
  const unexpired = () => ({ expiresAt: { $gt: now() } });
  const markStale = (filter: QueryFilter<IExtractionTask>): Promise<void> =>
    failStaleTasks(filter, now(), staleAfterMs);

  function checkSubmittedUrl(rawUrl: string): URL {
    const check = checkUrl(rawUrl, {
      extraRestrictedDomains: options.extraRestrictedDomains,
      allowedPorts: options.allowedPorts,
      allowLinkedIn: options.allowLinkedIn,
    });
    if (check.ok) {
      return check.url;
    }
    switch (check.reason) {
      case 'SITE_RESTRICTED':
        throw new AppError(422, 'SITE_RESTRICTED', EXTRACTION_ERROR_MESSAGES.SITE_RESTRICTED, {
          manualEntry: true,
        });
      case 'INVALID_URL':
        throw new AppError(400, 'VALIDATION_ERROR', 'Validation failed', [
          { path: 'url', message: 'Must be a valid http(s) URL' },
        ]);
      default:
        throw new AppError(400, 'URL_NOT_ALLOWED', EXTRACTION_ERROR_MESSAGES.URL_BLOCKED);
    }
  }

  async function enforceLimits(userId: string): Promise<void> {
    const [active, today] = await Promise.all([
      // "Two at a time" applies to pasted links only; extension batches have their own daily limit.
      ExtractionTask.countDocuments({
        userId,
        status: { $in: UNFINISHED },
        origin: { $ne: 'EXTENSION' },
        ...unexpired(),
      }),
      countTasksInLast24h(userId, now()),
    ]);
    if (active >= limits.maxActivePerUser || today >= limits.maxTasksPerUserPerDay) {
      throw new AppError(429, 'EXTRACTION_LIMIT_REACHED', EXTRACTION_LIMIT_REACHED_MESSAGE);
    }
  }

  async function submitExtraction(
    userId: string,
    rawUrl: string,
  ): Promise<{ task: ExtractionTaskView; created: boolean }> {
    const url = checkSubmittedUrl(rawUrl);
    url.hash = '';
    const sourceUrl = url.href;

    if (!queue || encryptionSecret === null) {
      throw new AppError(503, 'EXTRACTION_UNAVAILABLE', EXTRACTION_ERROR_MESSAGES.QUEUE_UNAVAILABLE);
    }
    // Before anything is stored, so a refusal does not count towards the daily limit.
    if (!(await hasWorkingKey(userId))) {
      throw new AppError(409, 'AI_KEY_REQUIRED', AI_KEY_REQUIRED_MESSAGE);
    }

    await markStale({ userId });

    const existing = await ExtractionTask.findOne({
      userId,
      sourceUrl,
      status: { $in: UNFINISHED },
      dismissedAt: null,
      ...unexpired(),
    }).lean<StoredTask>();
    if (existing) {
      return { task: toTaskView(existing), created: false };
    }

    await enforceLimits(userId);

    const task = await ExtractionTask.create({ userId, sourceUrl });
    try {
      await queue.enqueue(task.id);
    } catch {
      // The error can contain connection details; neither it nor its text is stored or returned.
      await ExtractionTask.updateOne(
        { _id: task._id },
        {
          $set: {
            status: 'FAILED',
            stage: 'FAILED',
            errorCode: 'QUEUE_UNAVAILABLE',
            errorMessage: EXTRACTION_ERROR_MESSAGES.QUEUE_UNAVAILABLE,
          },
        },
      );
      throw new AppError(503, 'EXTRACTION_UNAVAILABLE', EXTRACTION_ERROR_MESSAGES.QUEUE_UNAVAILABLE);
    }
    return { task: toTaskView(task.toObject<StoredTask>()), created: true };
  }

  async function getExtraction(userId: string, taskId: string): Promise<ExtractionTaskView> {
    return toTaskView(await findUnexpiredTask(userId, taskId, now(), staleAfterMs));
  }

  function sourceUrlValidationError(message: string): AppError {
    return new AppError(400, 'VALIDATION_ERROR', 'Validation failed', [{ path: 'sourceUrl', message }]);
  }

  /**
   * Returns the Job for a task. The first caller claims the task by writing a pre-chosen job id,
   * then creates the Job with that id; any repeat or concurrent caller finds the id taken
   * (duplicate key) and gets that same Job back. A crash between claim and create is repaired by
   * the next call, which creates the Job with the claimed id.
   */
  async function confirmExtraction(
    userId: string,
    taskId: string,
    input: ConfirmExtractionInput,
  ): Promise<{ job: JobView; created: boolean }> {
    let task = await findUnexpiredTask(userId, taskId, now(), staleAfterMs);
    if (task.status !== 'COMPLETED') {
      throw new AppError(409, 'EXTRACTION_NOT_COMPLETED', 'This extraction has not completed, so it cannot be saved yet.');
    }

    let jobSourceUrl: string;
    if (task.sourceUrl === null) {
      if (input.sourceUrl === undefined) {
        throw sourceUrlValidationError('This post needs a link before it can be saved.');
      }
      jobSourceUrl = input.sourceUrl;
    } else {
      if (input.sourceUrl !== undefined) {
        throw sourceUrlValidationError('This task already has its link.');
      }
      jobSourceUrl = task.sourceUrl;
    }

    if ((task.audience ?? 'UNKNOWN') === 'LIMITED' && input.visibility !== 'PRIVATE') {
      throw new AppError(409, 'POST_NOT_PUBLIC', POST_NOT_PUBLIC_MESSAGE);
    }
    // Checked before claiming the job id, so a refusal leaves the draft pending.
    await assertCanShare(userId, input.communityIds);

    if (!task.jobId) {
      const claimed = await ExtractionTask.findOneAndUpdate(
        { _id: taskId, userId, status: 'COMPLETED', jobId: null, dismissedAt: null, ...unexpired() },
        { $set: { jobId: new Types.ObjectId() } },
        { returnDocument: 'after' },
      ).lean<StoredTask>();
      // Lost the race to a concurrent confirm: use whatever id that one claimed.
      task = claimed ?? (await findUnexpiredTask(userId, taskId, now(), staleAfterMs));
    }
    const jobId = task.jobId;
    if (!jobId) {
      throw new AppError(409, 'EXTRACTION_NOT_COMPLETED', 'This extraction has not completed, so it cannot be saved yet.');
    }

    try {
      const job = await createJob(userId, { ...input, sourceUrl: jobSourceUrl }, { id: jobId });
      return { job, created: true };
    } catch (error) {
      if (!isDuplicateKeyError(error)) {
        throw error;
      }
    }

    try {
      return { job: await getJob(userId, jobId.toString()), created: false };
    } catch (error) {
      if (error instanceof AppError && error.statusCode === 404) {
        throw new AppError(409, 'EXTRACTION_ALREADY_CONFIRMED', 'This extraction was already saved as a job that no longer exists.');
      }
      throw error;
    }
  }

  return {
    submitExtraction,
    getExtraction,
    confirmExtraction,
    submitBatch: (userId: string, posts: Parameters<typeof extensionPosts.submitBatch>[1]): Promise<BatchResult[]> =>
      extensionPosts.submitBatch(userId, posts),
    listPending: (userId: string, query: PendingQuery): Promise<PendingResult> =>
      extensionPosts.listPending(userId, query),
    retryExtraction: (userId: string, taskId: string): Promise<ExtractionTaskView> =>
      extensionPosts.retryExtraction(userId, taskId),
    dismissExtraction: (userId: string, taskId: string): Promise<void> =>
      extensionPosts.dismissExtraction(userId, taskId),
  };
}

export type ExtractionService = ReturnType<typeof createExtractionService>;
