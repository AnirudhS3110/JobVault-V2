import { toCapturedPage } from './captured-page.js';
import { EXTRACTION_ERROR_MESSAGES } from './extraction.messages.js';
import {
  ExtractionTask,
  type ExtractionErrorCode,
  type ExtractionStage,
  type IExtractionTask,
} from './extraction.model.js';
import { extractedJobDataSchema, type ExtractedJobData } from './extraction.data.js';
import type { ShortLinkResolver } from './linkedin-short-link.js';
import type { GeminiExtractor } from './gemini.client.js';
import { readJobPage, readPageContent } from './read-job-page.js';
import type { RobotsDecision } from './robots.service.js';
import { checkUrl, type UrlCheck } from './url-guard.js';

/*
 * BOUNDARY (docs/DECISIONS.md J3): this file runs in the worker process. It may touch MongoDB
 * only through ExtractionTask, and only the lifecycle fields in TaskUpdate below (`aiFor` reads the
 * owner's AiKey and may mark it rejected, see ai-keys/ai-key.resolver.ts). It must never
 * import or use Job or Application: a Job is created only when the user confirms a draft.
 * ESLint enforces the imports; extraction.processor.test.ts asserts that no Job appears.
 */

/** What opening a page produced. Redirects have already been followed. */
export interface FetchedPage {
  html: string;
  finalUrl: string;
  /** Final HTTP status of the main document. */
  status: number;
}

/** Thrown by a page fetcher. `transient` faults (a crashed browser) are worth one more attempt. */
export class PageFetchError extends Error {
  constructor(
    public readonly code: ExtractionErrorCode,
    public readonly transient = false,
  ) {
    super(code);
    this.name = 'PageFetchError';
  }
}

export interface PageFetcher {
  /**
   * Opens the page and returns its HTML. `authorize` must be called for the first URL and every
   * main-frame redirect before the browser requests it; a non-null answer is the task error to
   * fail with, and the request must not be made.
   */
  fetch(url: string, authorize: (url: string) => Promise<ExtractionErrorCode | null>): Promise<FetchedPage>;
}

export type FetcherName = 'chrome' | 'polite';

export interface ProcessorDeps {
  robots: { check(url: string): Promise<RobotsDecision> };
  /** Opens the page. There is one reader; a page that refuses is not opened with another one. */
  reader: { fetcher: PageFetcher; obeysRobots: boolean; linkedIn: boolean };
  /** Finds where a lnkd.in link leads. Absent: those links stay restricted. */
  resolveShortLink?: ShortLinkResolver;
  /**
   * The reader the task's owner has unlocked with their own key, or null when they have no usable
   * key. Must not throw. Null here when this server cannot use keys at all.
   */
  aiFor: ((userId: string) => Promise<GeminiExtractor | null>) | null;
  extraRestrictedDomains: readonly string[];
  /** Widens the allowed ports. Tests only (a local fixture server); production leaves it unset. */
  allowedPorts?: ReadonlySet<string>;
  now?: () => Date;
  /** Announces that a stored task changed. Best effort: a failure never affects the task. */
  notify?: (taskId: string) => Promise<void>;
  /** Receives task id, stage, host and field names only: never URLs with queries, page text, values or secrets. */
  log?: (event: {
    taskId: string;
    stage: string;
    host?: string;
    outcome?: string;
    fetcher?: FetcherName;
    /** Names of the fields whose value was dropped because the page does not state it. */
    dropped?: readonly string[];
  }) => void;
}

export interface ProcessOptions {
  /** 1-based BullMQ attempt number, and how many attempts it will make in total. */
  attempt: number;
  maxAttempts: number;
}

/** The only task fields a worker may write. userId, jobId and expiresAt are never among them. */
type TaskUpdate = Partial<
  Pick<
    IExtractionTask,
    'status' | 'stage' | 'finalUrl' | 'extractedData' | 'errorCode' | 'errorMessage' | 'captured'
  >
>;

class TaskFailure extends Error {
  constructor(public readonly code: ExtractionErrorCode) {
    super(code);
  }
}

const ACCESS_DENIED_STATUSES = new Set([401, 403, 429, 999]);
/** The site says that there is no such page, for example because the job was taken down. */
const GONE_STATUSES = new Set([404, 410]);
/** Reading the captured text would fail in the same way, so these end the task. */
const AI_STOP_CODES = new Set<ExtractionErrorCode>([
  'AI_KEY_MISSING',
  'AI_KEY_REJECTED',
  'RATE_LIMITED',
  'AI_UNAVAILABLE',
]);

type Authorize = (url: string) => Promise<ExtractionErrorCode | null>;

interface Draft {
  data: ExtractedJobData;
  dropped: readonly string[];
  /** Where the page ended up; null when captured text was read without opening a page. */
  finalUrl: string | null;
}

function guardFailureCode(check: UrlCheck): ExtractionErrorCode | null {
  if (check.ok) {
    return null;
  }
  return check.reason === 'SITE_RESTRICTED' ? 'SITE_RESTRICTED' : 'URL_BLOCKED';
}

function robotsFailureCode(decision: RobotsDecision): ExtractionErrorCode | null {
  if (decision.allowed) {
    return null;
  }
  return decision.reason === 'URL_NOT_ALLOWED' ? 'URL_BLOCKED' : 'SITE_RESTRICTED';
}

export async function processExtractionTask(
  taskId: string,
  deps: ProcessorDeps,
  options: ProcessOptions = { attempt: 1, maxAttempts: 1 },
): Promise<void> {
  const now = deps.now ?? (() => new Date());
  const log = deps.log ?? (() => undefined);

  async function announce(): Promise<void> {
    try {
      await deps.notify?.(taskId);
    } catch {
      // The error can contain connection details, so only the fact is logged. The client still polls.
      log({ taskId, stage: 'NOTIFY', outcome: 'failed' });
    }
  }

  /** Writes only while the task is still PROCESSING, so a finished task is never overwritten. */
  async function update(fields: TaskUpdate): Promise<boolean> {
    const result = await ExtractionTask.updateOne({ _id: taskId, status: 'PROCESSING' }, { $set: fields });
    const changed = result.modifiedCount > 0;
    if (changed) {
      await announce();
    }
    return changed;
  }
  const stage = (next: ExtractionStage, host?: string, fetcher?: FetcherName): Promise<boolean> => {
    log({ taskId, stage: next, host, fetcher });
    return update({ stage: next });
  };
  const fail = (code: ExtractionErrorCode, finalUrl?: string): Promise<boolean> => {
    log({ taskId, stage: 'FAILED', outcome: code });
    return update({
      status: 'FAILED',
      stage: 'FAILED',
      errorCode: code,
      errorMessage: EXTRACTION_ERROR_MESSAGES[code],
      ...(finalUrl && { finalUrl }),
    });
  };

  // Claim. An expired, finished or unknown task is skipped: a duplicate delivery does nothing.
  const claimTime = now();
  const task = await ExtractionTask.findOneAndUpdate(
    { _id: taskId, status: { $in: ['QUEUED', 'PROCESSING'] }, expiresAt: { $gt: claimTime } },
    { $set: { status: 'PROCESSING', startedAt: claimTime } },
    { returnDocument: 'after' },
  ).lean<IExtractionTask>();
  if (!task) {
    return;
  }
  await announce();
  const { sourceUrl, captured } = task;
  const ownerId = task.userId.toString();

  const reader = deps.reader;
  const readerName: FetcherName = reader.obeysRobots ? 'polite' : 'chrome';
  const checkTarget = (url: string, allowLinkedIn: boolean): UrlCheck =>
    checkUrl(url, {
      extraRestrictedDomains: deps.extraRestrictedDomains,
      allowedPorts: deps.allowedPorts,
      allowLinkedIn,
    });

  /** The page to read: the submitted URL, or for a lnkd.in link the place it leads to. */
  async function findTarget(linkUrl: string): Promise<UrlCheck> {
    const submitted = checkTarget(linkUrl, reader.linkedIn);
    if (!submitted.ok || submitted.site !== 'linkedin-short') {
      return submitted;
    }
    if (!deps.resolveShortLink) {
      return { ok: false, reason: 'SITE_RESTRICTED' };
    }
    const destination = await deps.resolveShortLink(submitted.url.href);
    if (!destination) {
      throw new TaskFailure('NAVIGATION_FAILED');
    }
    const target = checkTarget(destination, true);
    // One short link must not lead to another.
    return target.ok && target.site === 'linkedin-short' ? { ok: false, reason: 'SITE_RESTRICTED' } : target;
  }

  /** The owner's reader. Looked up again here: the key can be gone since the link was submitted. */
  async function findAi(): Promise<GeminiExtractor> {
    if (!deps.aiFor) {
      throw new TaskFailure('AI_UNAVAILABLE');
    }
    const ai = await deps.aiFor(ownerId);
    if (!ai) {
      throw new TaskFailure('AI_KEY_MISSING');
    }
    return ai;
  }

  /** Opens the resolved link and reads the page with one fetcher. Throws when there is none. */
  async function readFromTarget(linkUrl: string, target: UrlCheck, ai: GeminiExtractor): Promise<Draft> {
    const pageUrl = target.ok ? target.url.href : linkUrl;
    const isLinkedIn = target.ok && target.site === 'linkedin';
    // Only a task whose target is LinkedIn may end up there; a redirect from elsewhere may not.
    const guard = (url: string): UrlCheck => checkTarget(url, isLinkedIn);

    /**
     * The polite reader obeys robots.txt. The chrome reader does not consult it (docs/DECISIONS.md
     * Y2); a LinkedIn task that ends on its sign-in page is ACCESS_RESTRICTED.
     */
    const authorize: Authorize = reader.obeysRobots
      ? async (url) => {
          const refused = guardFailureCode(guard(url));
          if (refused) {
            return refused;
          }
          return robotsFailureCode(await deps.robots.check(url));
        }
      : (url) => {
          const refused = guardFailureCode(guard(url));
          // LinkedIn answers with its sign-in page when it does not want to show the one asked for.
          return Promise.resolve(isLinkedIn && refused === 'SITE_RESTRICTED' ? 'ACCESS_RESTRICTED' : refused);
        };

    // The polite reader checks robots.txt before the page is opened; chrome checks only the address.
    if (reader.obeysRobots) {
      const disallowed = isLinkedIn ? null : await authorize(pageUrl);
      if (disallowed) {
        throw new TaskFailure(disallowed);
      }
    }
    await stage('URL_VALIDATED', new URL(pageUrl).hostname);

    await stage('OPENING_PAGE', undefined, readerName);
    const page = await reader.fetcher.fetch(pageUrl, authorize);

    // The page may have redirected somewhere that is not allowed; check where it ended up.
    const landed = await authorize(page.finalUrl);
    if (landed) {
      throw new TaskFailure(landed);
    }
    if (page.status < 200 || page.status >= 300) {
      log({ taskId, stage: 'PAGE_REFUSED', outcome: `HTTP ${page.status}`, fetcher: readerName });
    }
    if (GONE_STATUSES.has(page.status)) {
      throw new TaskFailure('NOTHING_EXTRACTED');
    }
    if (ACCESS_DENIED_STATUSES.has(page.status)) {
      throw new TaskFailure('ACCESS_RESTRICTED');
    }
    if (page.status < 200 || page.status >= 300) {
      throw new TaskFailure('NAVIGATION_FAILED');
    }

    await stage('EXTRACTING_METADATA');
    const outcome = await readJobPage({ html: page.html, url: page.finalUrl, isLinkedIn, ai });
    if (!outcome.ok) {
      throw new TaskFailure(outcome.code);
    }

    await stage('NORMALIZING');
    return { data: extractedJobDataSchema.parse(outcome.data), dropped: outcome.dropped, finalUrl: page.finalUrl };
  }

  /** Reads the text the extension sent, without opening any page. */
  async function readCaptured(ai: GeminiExtractor, post: NonNullable<IExtractionTask['captured']>): Promise<Draft> {
    await stage('EXTRACTING_METADATA');
    const outcome = await readPageContent(toCapturedPage(post, sourceUrl), ai, { keepLists: true });
    if (!outcome.ok) {
      throw new TaskFailure(outcome.code);
    }

    await stage('NORMALIZING');
    return { data: extractedJobDataSchema.parse(outcome.data), dropped: outcome.dropped, finalUrl: null };
  }

  async function resolveTarget(linkUrl: string): Promise<UrlCheck> {
    const target = await findTarget(linkUrl);
    const refusal = guardFailureCode(target);
    if (refusal) {
      throw new TaskFailure(refusal);
    }
    return target;
  }

  async function complete(draft: Draft): Promise<void> {
    log({ taskId, stage: 'COMPLETED', outcome: draft.data.usedAi ? 'ai' : 'page', dropped: draft.dropped });
    await update({
      status: 'COMPLETED',
      stage: 'COMPLETED',
      finalUrl: draft.finalUrl,
      extractedData: draft.data,
      errorCode: null,
      errorMessage: null,
      ...(captured && { captured: { ...captured, text: '' } }),
    });
  }

  async function readLink(linkUrl: string): Promise<Draft> {
    // The address is checked before the key.
    const target = await resolveTarget(linkUrl);
    return readFromTarget(linkUrl, target, await findAi());
  }

  /**
   * Complete captured text never needs the page. A cut-off post is read from its link first, and
   * from the captured text when that gives no job. Without captured text there is only the link.
   */
  async function readDraft(): Promise<Draft> {
    if (!captured || captured.text.trim() === '') {
      if (sourceUrl === null) {
        throw new TaskFailure('NOTHING_EXTRACTED');
      }
      return readLink(sourceUrl);
    }
    if (captured.cutOff && sourceUrl !== null) {
      try {
        return await readLink(sourceUrl);
      } catch (error) {
        if (error instanceof TaskFailure && AI_STOP_CODES.has(error.code)) {
          throw error;
        }
        // The raw error can hold addresses or page text, so only its code is logged.
        const known = error instanceof TaskFailure || error instanceof PageFetchError;
        log({ taskId, stage: 'LINK_NOT_READ', outcome: known ? error.code : 'unexpected error' });
      }
    }
    return readCaptured(await findAi(), captured);
  }

  try {
    await complete(await readDraft());
  } catch (error) {
    await handleFailure(error, options, fail);
  }
}

/**
 * Deterministic failures end the task. Anything else (a crashed browser, a bug) is rethrown so
 * BullMQ retries it, until the last attempt, which ends the task as WORKER_ERROR instead of
 * leaving it stuck. The raw error is never stored.
 */
async function handleFailure(
  error: unknown,
  options: ProcessOptions,
  fail: (code: ExtractionErrorCode) => Promise<boolean>,
): Promise<void> {
  if (error instanceof TaskFailure) {
    await fail(error.code);
    return;
  }
  const lastAttempt = options.attempt >= options.maxAttempts;
  if (error instanceof PageFetchError) {
    if (!error.transient || lastAttempt) {
      await fail(error.code);
      return;
    }
    throw error;
  }
  if (lastAttempt) {
    await fail('WORKER_ERROR');
    return;
  }
  throw error;
}
