import { Types } from 'mongoose';
import { AppError } from '../../utils/app-error.js';
import { createWorkingKeyCheck } from '../ai-keys/working-key.js';
import { createJob, getJob, type JobView } from '../jobs/jobs.service.js';
import { AI_KEY_REQUIRED_MESSAGE, EXTRACTION_ERROR_MESSAGES } from './extraction.messages.js';
import {
  ExtractionTask,
  type ExtractionErrorCode,
  type ExtractionStage,
  type ExtractionStatus,
  type IExtractionTask,
} from './extraction.model.js';
import type { ConfirmExtractionInput } from './extraction.validation.js';
import { checkUrl } from './url-guard.js';

/** The API's only way to reach the worker. The payload is the task id and nothing else. */
export interface ExtractionQueue {
  enqueue(taskId: string): Promise<void>;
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
  sourceUrl: string;
  finalUrl: string | null;
  status: ExtractionStatus;
  stage: ExtractionStage;
  extractedData: Record<string, unknown> | null;
  error: { code: ExtractionErrorCode; message: string } | null;
  jobId: string | null;
  createdAt: Date;
  updatedAt: Date;
  expiresAt: Date;
}

const UNFINISHED: ExtractionStatus[] = ['QUEUED', 'PROCESSING'];
const DUPLICATE_KEY_ERROR = 11000;

type StoredTask = IExtractionTask & { _id: Types.ObjectId };

/** Never includes `userId`. */
function toView(task: StoredTask): ExtractionTaskView {
  return {
    id: task._id.toString(),
    sourceUrl: task.sourceUrl,
    finalUrl: task.finalUrl,
    status: task.status,
    stage: task.stage,
    extractedData: task.extractedData,
    error: task.errorCode
      ? { code: task.errorCode, message: task.errorMessage ?? EXTRACTION_ERROR_MESSAGES[task.errorCode] }
      : null,
    jobId: task.jobId ? task.jobId.toString() : null,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
    expiresAt: task.expiresAt,
  };
}

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === DUPLICATE_KEY_ERROR;
}

export function createExtractionService(options: ExtractionServiceOptions) {
  const { queue, encryptionSecret, limits, now, staleAfterMs } = options;
  const hasWorkingKey = createWorkingKeyCheck(encryptionSecret);

  /** Expiry is enforced here on every read; MongoDB's TTL deletion is only clean-up. */
  const unexpired = () => ({ expiresAt: { $gt: now() } });

  /** A task nobody finished (worker down, crashed) must not block its owner forever. */
  async function failStaleTasks(filter: Record<string, unknown>): Promise<void> {
    await ExtractionTask.updateMany(
      {
        ...filter,
        status: { $in: UNFINISHED },
        createdAt: { $lt: new Date(now().getTime() - staleAfterMs) },
      },
      {
        $set: {
          status: 'FAILED',
          stage: 'FAILED',
          errorCode: 'TASK_TIMEOUT',
          errorMessage: EXTRACTION_ERROR_MESSAGES.TASK_TIMEOUT,
        },
      },
    );
  }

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
      ExtractionTask.countDocuments({ userId, status: { $in: UNFINISHED }, ...unexpired() }),
      ExtractionTask.countDocuments({ userId, ...unexpired() }),
    ]);
    if (active >= limits.maxActivePerUser || today >= limits.maxTasksPerUserPerDay) {
      throw new AppError(
        429,
        'EXTRACTION_LIMIT_REACHED',
        'You have reached the extraction limit. Wait for current extractions to finish, or enter the job manually.',
      );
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

    await failStaleTasks({ userId });

    const existing = await ExtractionTask.findOne({
      userId,
      sourceUrl,
      status: { $in: UNFINISHED },
      ...unexpired(),
    }).lean<StoredTask>();
    if (existing) {
      return { task: toView(existing), created: false };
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
    return { task: toView(task.toObject<StoredTask>()), created: true };
  }

  async function findOwnedTask(userId: string, taskId: string): Promise<StoredTask> {
    await failStaleTasks({ _id: taskId, userId });
    const task = await ExtractionTask.findOne({ _id: taskId, userId, ...unexpired() }).lean<StoredTask>();
    if (!task) {
      throw new AppError(404, 'NOT_FOUND', 'Extraction not found');
    }
    return task;
  }

  async function getExtraction(userId: string, taskId: string): Promise<ExtractionTaskView> {
    return toView(await findOwnedTask(userId, taskId));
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
    let task = await findOwnedTask(userId, taskId);
    if (task.status !== 'COMPLETED') {
      throw new AppError(409, 'EXTRACTION_NOT_COMPLETED', 'This extraction has not completed, so it cannot be saved yet.');
    }

    if (!task.jobId) {
      const claimed = await ExtractionTask.findOneAndUpdate(
        { _id: taskId, userId, status: 'COMPLETED', jobId: null, ...unexpired() },
        { $set: { jobId: new Types.ObjectId() } },
        { returnDocument: 'after' },
      ).lean<StoredTask>();
      // Lost the race to a concurrent confirm: use whatever id that one claimed.
      task = claimed ?? (await findOwnedTask(userId, taskId));
    }
    const jobId = task.jobId;
    if (!jobId) {
      throw new AppError(409, 'EXTRACTION_NOT_COMPLETED', 'This extraction has not completed, so it cannot be saved yet.');
    }

    try {
      const job = await createJob(userId, { ...input, sourceUrl: task.sourceUrl }, { id: jobId });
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

  return { submitExtraction, getExtraction, confirmExtraction };
}

export type ExtractionService = ReturnType<typeof createExtractionService>;
