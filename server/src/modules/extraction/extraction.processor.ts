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
import { readJobPage } from './read-job-page.js';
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

export type FetcherName = 'chrome' | 'polite' | 'crawl4ai';

export interface ProcessorDeps {
  robots: { check(url: string): Promise<RobotsDecision> };
  /** Opens the page. */
  reader: { fetcher: PageFetcher; obeysRobots: boolean; linkedIn: boolean };
  /**
   * Crawl4AI, tried once when the chrome reader could not read the page (docs/DECISIONS.md Y10).
   * Null or absent: there is no second try. Never set together with the polite reader.
   */
  backup?: PageFetcher | null;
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
  Pick<IExtractionTask, 'status' | 'stage' | 'finalUrl' | 'extractedData' | 'errorCode' | 'errorMessage'>
>;

class TaskFailure extends Error {
  constructor(
    public readonly code: ExtractionErrorCode,
    /** The site itself said so: another reader would get the same answer. */
    public readonly isFinal = false,
  ) {
    super(code);
  }
}

const ACCESS_DENIED_STATUSES = new Set([401, 403, 429, 999]);
/** The site says that there is no such page, for example because the job was taken down. */
const GONE_STATUSES = new Set([404, 410]);

/** Failures of the page itself. Anything else, such as a list of jobs or a Gemini problem, says more. */
const PAGE_UNREADABLE_CODES: ReadonlySet<ExtractionErrorCode> = new Set([
  'ACCESS_RESTRICTED',
  'NAVIGATION_FAILED',
  'PAGE_TIMEOUT',
  'UNSUPPORTED_CONTENT',
  'WORKER_ERROR',
]);

/**
 * Whether another reader may do better: the page refused, did not open, was empty, or the browser
 * itself failed. Not for a refused address, an error answer such as 404, a list of jobs, or a
 * problem with Gemini or the key: those would be the same again.
 */
function isWorthBackup(error: unknown): boolean {
  if (error instanceof PageFetchError) {
    return error.code !== 'UNSUPPORTED_CONTENT' && PAGE_UNREADABLE_CODES.has(error.code);
  }
  if (error instanceof TaskFailure) {
    return !error.isFinal && (error.code === 'ACCESS_RESTRICTED' || error.code === 'NOTHING_EXTRACTED');
  }
  return true;
}

type Authorize = (url: string) => Promise<ExtractionErrorCode | null>;

interface Draft {
  fetcher: FetcherName;
  data: ExtractedJobData;
  dropped: readonly string[];
  finalUrl: string;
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
  const task = await ExtractionTask.findOneAndUpdate(
    { _id: taskId, status: { $in: ['QUEUED', 'PROCESSING'] }, expiresAt: { $gt: now() } },
    { $set: { status: 'PROCESSING' } },
    { returnDocument: 'after' },
  ).lean<IExtractionTask>();
  if (!task) {
    return;
  }
  await announce();
  const { sourceUrl } = task;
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
  async function findTarget(): Promise<UrlCheck> {
    const submitted = checkTarget(sourceUrl, reader.linkedIn);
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

  let target: UrlCheck;
  try {
    target = await findTarget();
  } catch (error) {
    await handleFailure(error, options, fail);
    return;
  }
  const pageUrl = target.ok ? target.url.href : sourceUrl;
  const isLinkedIn = target.ok && target.site === 'linkedin';
  // Only a task whose target is LinkedIn may end up there; a redirect from elsewhere may not.
  const guard = (url: string): UrlCheck => checkTarget(url, isLinkedIn);

  /**
   * The polite reader obeys robots.txt. The chrome reader does not consult it (docs/DECISIONS.md
   * Y2); a LinkedIn task that ends on its sign-in page is ACCESS_RESTRICTED.
   */
  const authorize: Authorize = reader.obeysRobots
    ? async (url) => {
        const refusal = guardFailureCode(guard(url));
        if (refusal) {
          return refusal;
        }
        return robotsFailureCode(await deps.robots.check(url));
      }
    : (url) => {
        const refusal = guardFailureCode(guard(url));
        // LinkedIn answers with its sign-in page when it does not want to show the one asked for.
        return Promise.resolve(isLinkedIn && refusal === 'SITE_RESTRICTED' ? 'ACCESS_RESTRICTED' : refusal);
      };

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

  /** Opens the page with one fetcher and reads the draft. Throws when there is none. */
  async function readPage(name: FetcherName, fetcher: PageFetcher, allow: Authorize, ai: GeminiExtractor): Promise<Draft> {
    await stage('OPENING_PAGE', undefined, name);
    const page = await fetcher.fetch(pageUrl, allow);

    // The page may have redirected somewhere that is not allowed; check where it ended up.
    const landed = await allow(page.finalUrl);
    if (landed) {
      throw new TaskFailure(landed);
    }
    if (page.status < 200 || page.status >= 300) {
      log({ taskId, stage: 'PAGE_REFUSED', outcome: `HTTP ${page.status}`, fetcher: name });
    }
    if (GONE_STATUSES.has(page.status)) {
      throw new TaskFailure('NOTHING_EXTRACTED', true);
    }
    if (ACCESS_DENIED_STATUSES.has(page.status)) {
      throw new TaskFailure('ACCESS_RESTRICTED');
    }
    if (page.status < 200 || page.status >= 300) {
      throw new TaskFailure('NAVIGATION_FAILED');
    }

    await stage('EXTRACTING_METADATA');
    const outcome = await readJobPage({ html: page.html, isLinkedIn, ai });
    if (!outcome.ok) {
      throw new TaskFailure(outcome.code);
    }

    await stage('NORMALIZING');
    return {
      fetcher: name,
      data: extractedJobDataSchema.parse(outcome.data),
      dropped: outcome.dropped,
      finalUrl: page.finalUrl,
    };
  }

  /** The backup's draft. When it cannot open the page either, the first failure is the one that counts. */
  async function readWithBackup(backup: PageFetcher, firstFailure: unknown, ai: GeminiExtractor): Promise<Draft> {
    try {
      return await readPage('crawl4ai', backup, authorize, ai);
    } catch (error) {
      const saysMore = error instanceof TaskFailure && !PAGE_UNREADABLE_CODES.has(error.code);
      throw saysMore ? error : firstFailure;
    }
  }

  try {
    const refusal = guardFailureCode(target);
    if (refusal) {
      throw new TaskFailure(refusal);
    }
    const ai = await findAi();

    // The polite reader checks robots.txt before the page is opened; chrome checks only the address.
    if (reader.obeysRobots) {
      const disallowed = isLinkedIn ? null : await authorize(pageUrl);
      if (disallowed) {
        throw new TaskFailure(disallowed);
      }
    }
    await stage('URL_VALIDATED', new URL(pageUrl).hostname);
    let draft: Draft;
    try {
      draft = await readPage(readerName, reader.fetcher, authorize, ai);
    } catch (error) {
      if (!deps.backup || !isWorthBackup(error)) {
        throw error;
      }
      draft = await readWithBackup(deps.backup, error, ai);
    }

    log({
      taskId,
      stage: 'COMPLETED',
      outcome: draft.data.usedAi ? 'ai' : 'page',
      fetcher: draft.fetcher,
      dropped: draft.dropped,
    });
    await update({
      status: 'COMPLETED',
      stage: 'COMPLETED',
      finalUrl: draft.finalUrl,
      extractedData: draft.data,
      errorCode: null,
      errorMessage: null,
    });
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
