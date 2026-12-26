import type { QueryFilter, Types } from 'mongoose';
import { AppError } from '../../utils/app-error.js';
import { buildSiteCondition, JOB_SITES, siteOf, type JobSite } from '../jobs/job-sites.js';
import { hasOwnJobFrom } from '../jobs/jobs.service.js';
import {
  AI_KEY_REQUIRED_MESSAGE,
  DESCRIPTION_NEEDED_MESSAGE,
  EXTRACTION_ERROR_MESSAGES,
  EXTRACTION_LIMIT_REACHED_MESSAGE,
  EXTRACTION_NOT_RETRYABLE_MESSAGE,
  LINK_NOT_ALLOWED_MESSAGE,
} from './extraction.messages.js';
import {
  EXTENSION_TASK_TTL_MS,
  ExtractionTask,
  MAX_QUEUE_WAIT_MS,
  type ExtractionStatus,
  type ICapturedPost,
  type IExtractionTask,
} from './extraction.model.js';
import type { BatchPostInput, PendingQuery } from './extraction.validation.js';
import type { ExtractionLimits, ExtractionQueue, ExtractionTaskView } from './extraction.service.js';
import { checkUrl, classifyLinkedInUrl, isLinkedInHost } from './url-guard.js';

export type StoredTask = IExtractionTask & { _id: Types.ObjectId };

const UNFINISHED: ExtractionStatus[] = ['QUEUED', 'PROCESSING'];
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_PENDING_CAPTURED_TEXT = 200;

export interface BatchResult {
  clientId: string;
  outcome: 'CREATED' | 'PENDING' | 'ALREADY_ADDED' | 'REFUSED';
  taskId: string | null;
  error: { code: string; message: string } | null;
}

export interface PendingSiteCount {
  value: JobSite;
  count: number;
}

export interface PendingResult {
  tasks: ExtractionTaskView[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
  sites: PendingSiteCount[];
}

export interface ExtensionPostsServiceOptions {
  queue: ExtractionQueue | null;
  encryptionSecret: string | null;
  hasWorkingKey: (userId: string) => Promise<boolean>;
  limits: ExtractionLimits;
  extraRestrictedDomains: readonly string[];
  allowedPorts?: ReadonlySet<string>;
  allowLinkedIn: boolean;
  now: () => Date;
  staleAfterMs: number;
}

/** Old documents have no origin or dismissedAt; missing origin counts as LINK and missing dismissedAt as null. */
export function toTaskView(
  task: StoredTask,
  options: { capturedTextLimit?: number } = {},
): ExtractionTaskView {
  const captured: ICapturedPost | null = task.captured
    ? {
        ...task.captured,
        ...(options.capturedTextLimit !== undefined && {
          text: task.captured.text.slice(0, options.capturedTextLimit),
        }),
      }
    : null;
  return {
    id: task._id.toString(),
    sourceUrl: task.sourceUrl ?? null,
    finalUrl: task.finalUrl ?? null,
    status: task.status,
    stage: task.stage,
    extractedData: task.extractedData ?? null,
    error: task.errorCode
      ? { code: task.errorCode, message: task.errorMessage ?? EXTRACTION_ERROR_MESSAGES[task.errorCode] }
      : null,
    jobId: task.jobId ? task.jobId.toString() : null,
    origin: task.origin ?? 'LINK',
    audience: task.audience ?? 'UNKNOWN',
    captured,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
    expiresAt: task.expiresAt,
  };
}

export async function failStaleTasks(
  filter: QueryFilter<IExtractionTask>,
  now: Date,
  staleAfterMs: number,
): Promise<void> {
  const staleBranches: QueryFilter<IExtractionTask>[] = [
    {
      ...filter,
      status: { $in: UNFINISHED },
      origin: { $ne: 'EXTENSION' },
      createdAt: { $lt: new Date(now.getTime() - staleAfterMs) },
    },
    {
      ...filter,
      status: 'QUEUED',
      origin: 'EXTENSION',
      queuedAt: { $lt: new Date(now.getTime() - MAX_QUEUE_WAIT_MS) },
    },
    {
      ...filter,
      status: 'PROCESSING',
      origin: 'EXTENSION',
      startedAt: { $lt: new Date(now.getTime() - staleAfterMs) },
    },
  ];
  await ExtractionTask.updateMany(
    { $or: staleBranches },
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

export async function countTasksInLast24h(userId: string, now: Date): Promise<number> {
  return ExtractionTask.countDocuments({
    userId,
    createdAt: { $gt: new Date(now.getTime() - DAY_MS) },
  });
}

export async function findUnexpiredTask(
  userId: string,
  taskId: string,
  now: Date,
  staleAfterMs: number,
  options: { includeDismissed?: boolean } = {},
): Promise<StoredTask> {
  await failStaleTasks({ _id: taskId, userId }, now, staleAfterMs);
  const task = await ExtractionTask.findOne({
    _id: taskId,
    userId,
    ...(options.includeDismissed === true ? {} : { dismissedAt: null }),
    expiresAt: { $gt: now },
  }).lean<StoredTask>();
  if (!task) {
    throw new AppError(404, 'NOT_FOUND', 'Extraction not found');
  }
  return task;
}

function refused(clientId: string, code: string, message: string): BatchResult {
  return { clientId, outcome: 'REFUSED', taskId: null, error: { code, message } };
}

export function createExtensionPostsService(options: ExtensionPostsServiceOptions) {
  const {
    queue,
    encryptionSecret,
    hasWorkingKey,
    limits,
    extraRestrictedDomains,
    allowedPorts,
    allowLinkedIn,
    now,
    staleAfterMs,
  } = options;

  function requireQueue(): ExtractionQueue {
    if (!queue || encryptionSecret === null) {
      throw new AppError(503, 'EXTRACTION_UNAVAILABLE', EXTRACTION_ERROR_MESSAGES.QUEUE_UNAVAILABLE);
    }
    return queue;
  }

  function resolvePostLink(
    post: BatchPostInput,
  ): { ok: true; sourceUrl: string | null; linkedin: boolean } | { ok: false } {
    if (post.kind === 'PAGE') {
      if (post.sourceUrl === null) {
        return { ok: false };
      }
      const check = checkUrl(post.sourceUrl, {
        extraRestrictedDomains,
        allowedPorts,
        allowLinkedIn,
      });
      if (!check.ok) {
        return { ok: false };
      }
      const url = check.url;
      url.hash = '';
      return { ok: true, sourceUrl: url.href, linkedin: isLinkedInHost(url.hostname) };
    }
    if (post.sourceUrl === null) {
      return post.kind === 'POST' ? { ok: true, sourceUrl: null, linkedin: false } : { ok: false };
    }
    let parsed: URL;
    try {
      parsed = new URL(post.sourceUrl);
    } catch {
      return { ok: false };
    }
    if (isLinkedInHost(parsed.hostname)) {
      const canonical = classifyLinkedInUrl(parsed);
      if (!canonical) {
        return { ok: false };
      }
      const isJob = canonical.pathname.startsWith('/jobs/view/');
      const isPost =
        canonical.pathname.startsWith('/posts/') || canonical.pathname.startsWith('/feed/update/urn:li:');
      if (post.kind === 'JOB' && !isJob) {
        return { ok: false };
      }
      if (post.kind === 'POST' && !isPost) {
        return { ok: false };
      }
      return { ok: true, sourceUrl: canonical.href, linkedin: true };
    }
    const check = checkUrl(post.sourceUrl, {
      extraRestrictedDomains,
      allowedPorts,
      allowLinkedIn,
    });
    if (!check.ok) {
      return { ok: false };
    }
    const url = check.url;
    url.hash = '';
    return { ok: true, sourceUrl: url.href, linkedin: false };
  }

  async function findPendingDuplicate(
    userId: string,
    post: BatchPostInput,
    sourceUrl: string | null,
  ): Promise<{ _id: Types.ObjectId } | null> {
    const at = now();
    // Only what Pending posts shows: a pasted link that was never saved is not there.
    const base = {
      userId,
      origin: 'EXTENSION' as const,
      dismissedAt: null,
      jobId: null,
      expiresAt: { $gt: at },
    };
    if (sourceUrl !== null) {
      return ExtractionTask.findOne({ ...base, sourceUrl })
        .select('_id')
        .sort({ createdAt: -1, _id: -1 })
        .lean<{ _id: Types.ObjectId }>();
    }
    return ExtractionTask.findOne({
      ...base,
      sourceUrl: null,
      'captured.text': post.text,
      status: { $in: ['QUEUED', 'PROCESSING', 'FAILED'] },
    })
      .select('_id')
      .sort({ createdAt: -1, _id: -1 })
      .lean<{ _id: Types.ObjectId }>();
  }

  async function submitPost(
    userId: string,
    post: BatchPostInput,
    availableQueue: ExtractionQueue,
  ): Promise<BatchResult> {
    const link = resolvePostLink(post);
    if (!link.ok) {
      return refused(post.clientId, 'LINK_NOT_ALLOWED', LINK_NOT_ALLOWED_MESSAGE);
    }
    if (post.kind === 'JOB' && post.text.trim() === '' && link.linkedin && !allowLinkedIn) {
      return refused(post.clientId, 'DESCRIPTION_NEEDED', DESCRIPTION_NEEDED_MESSAGE);
    }
    const { sourceUrl } = link;

    if (sourceUrl !== null) {
      const confirmed = await ExtractionTask.findOne({
        userId,
        sourceUrl,
        jobId: { $ne: null },
      })
        .select('_id')
        .lean<{ _id: Types.ObjectId }>();
      if (confirmed) {
        return { clientId: post.clientId, outcome: 'ALREADY_ADDED', taskId: confirmed._id.toString(), error: null };
      }
      if (await hasOwnJobFrom(userId, sourceUrl)) {
        return { clientId: post.clientId, outcome: 'ALREADY_ADDED', taskId: null, error: null };
      }
    }

    const pending = await findPendingDuplicate(userId, post, sourceUrl);
    if (pending) {
      return { clientId: post.clientId, outcome: 'PENDING', taskId: pending._id.toString(), error: null };
    }

    const nowDate = now();
    const createdInLastDay = await countTasksInLast24h(userId, nowDate);
    if (createdInLastDay >= limits.maxTasksPerUserPerDay) {
      return refused(post.clientId, 'EXTRACTION_LIMIT_REACHED', EXTRACTION_LIMIT_REACHED_MESSAGE);
    }

    const task = await ExtractionTask.create({
      userId,
      origin: 'EXTENSION',
      sourceUrl,
      captured: {
        kind: post.kind,
        text: post.text,
        cutOff: post.cutOff,
        author: post.author,
        title: post.title,
        company: post.company,
        location: post.location,
      },
      audience: post.audience,
      expiresAt: new Date(nowDate.getTime() + EXTENSION_TASK_TTL_MS),
      queuedAt: nowDate,
    });
    try {
      await availableQueue.enqueue(task.id, { background: true });
    } catch {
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
    }
    return { clientId: post.clientId, outcome: 'CREATED', taskId: task.id, error: null };
  }

  async function submitBatch(userId: string, posts: readonly BatchPostInput[]): Promise<BatchResult[]> {
    const availableQueue = requireQueue();
    if (!(await hasWorkingKey(userId))) {
      throw new AppError(409, 'AI_KEY_REQUIRED', AI_KEY_REQUIRED_MESSAGE);
    }
    await failStaleTasks({ userId }, now(), staleAfterMs);
    const results: BatchResult[] = [];
    for (const post of posts) {
      results.push(await submitPost(userId, post, availableQueue));
    }
    return results;
  }

  async function listPending(userId: string, query: PendingQuery): Promise<PendingResult> {
    await failStaleTasks({ userId }, now(), staleAfterMs);
    const at = now();
    const baseFilter: QueryFilter<IExtractionTask> = {
      userId,
      origin: 'EXTENSION',
      dismissedAt: null,
      jobId: null,
      expiresAt: { $gt: at },
    };
    const siteFilter = query.site?.length ? buildSiteCondition<IExtractionTask>(query.site) : null;
    const filter: QueryFilter<IExtractionTask> = siteFilter
      ? { $and: [baseFilter, siteFilter] }
      : baseFilter;
    const [tasks, total, siteRows] = await Promise.all([
      ExtractionTask.find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip((query.page - 1) * query.limit)
        .limit(query.limit)
        .lean<StoredTask[]>(),
      ExtractionTask.countDocuments(filter),
      ExtractionTask.find(baseFilter, 'sourceUrl').lean<{ sourceUrl: string | null }[]>(),
    ]);
    const counts = new Map<JobSite, number>();
    for (const row of siteRows) {
      const site = siteOf(row.sourceUrl);
      counts.set(site, (counts.get(site) ?? 0) + 1);
    }
    const chosen = new Set<JobSite>(query.site ?? []);
    const sites = JOB_SITES.map((value) => ({ value, count: counts.get(value) ?? 0 })).filter(
      (option) => option.count > 0 || chosen.has(option.value),
    );
    return {
      tasks: tasks.map((task) => toTaskView(task, { capturedTextLimit: MAX_PENDING_CAPTURED_TEXT })),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit),
      },
      sites,
    };
  }

  async function retryExtraction(userId: string, taskId: string): Promise<ExtractionTaskView> {
    const task = await findUnexpiredTask(userId, taskId, now(), staleAfterMs);
    if ((task.origin ?? 'LINK') !== 'EXTENSION' || task.status !== 'FAILED') {
      throw new AppError(409, 'EXTRACTION_NOT_RETRYABLE', EXTRACTION_NOT_RETRYABLE_MESSAGE);
    }
    const availableQueue = requireQueue();
    if (!(await hasWorkingKey(userId))) {
      throw new AppError(409, 'AI_KEY_REQUIRED', AI_KEY_REQUIRED_MESSAGE);
    }
    const retryAt = now();
    const updated = await ExtractionTask.findOneAndUpdate(
      {
        _id: taskId,
        userId,
        origin: 'EXTENSION',
        status: 'FAILED',
        dismissedAt: null,
        expiresAt: { $gt: retryAt },
      },
      {
        $set: {
          status: 'QUEUED',
          stage: 'QUEUED',
          queuedAt: retryAt,
          errorCode: null,
          errorMessage: null,
        },
      },
      { returnDocument: 'after' },
    ).lean<StoredTask>();
    if (!updated) {
      throw new AppError(409, 'EXTRACTION_NOT_RETRYABLE', EXTRACTION_NOT_RETRYABLE_MESSAGE);
    }
    try {
      await availableQueue.enqueue(taskId, { background: true, retry: retryAt.getTime() });
    } catch {
      await ExtractionTask.updateOne(
        { _id: taskId, status: 'QUEUED' },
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
    return toTaskView(updated);
  }

  async function dismissExtraction(userId: string, taskId: string): Promise<void> {
    const task = await findUnexpiredTask(userId, taskId, now(), staleAfterMs, { includeDismissed: true });
    if ((task.origin ?? 'LINK') !== 'EXTENSION') {
      throw new AppError(404, 'NOT_FOUND', 'Extraction not found');
    }
    if (task.dismissedAt != null) {
      return;
    }
    const dismissedAt = now();
    await ExtractionTask.updateOne(
      {
        _id: taskId,
        userId,
        origin: 'EXTENSION',
        dismissedAt: null,
        expiresAt: { $gt: dismissedAt },
      },
      {
        $set: {
          dismissedAt,
          ...(task.captured ? { 'captured.text': '' } : {}),
        },
      },
    );
  }

  return { submitBatch, listPending, retryExtraction, dismissExtraction };
}

export type ExtensionPostsService = ReturnType<typeof createExtensionPostsService>;
