import { EXTRACTION_ERROR_MESSAGES } from './extraction.messages.js';
import {
  ExtractionTask,
  type ExtractionErrorCode,
  type ExtractionStage,
  type IExtractionTask,
} from './extraction.model.js';
import { extractedJobDataSchema, hasUsefulContent, type ExtractedJobData } from './extraction.data.js';
import { extractFromHtml, looksLikeAccessBarrier } from './extractors.js';
import { extractFromLinkedIn } from './linkedin-extractor.js';
import type { ShortLinkResolver } from './linkedin-short-link.js';
import { hasAiGaps, mergeAiFields, type GeminiExtractor } from './gemini.client.js';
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

export type FetcherName = 'playwright' | 'crawl4ai';

export interface ProcessorDeps {
  robots: { check(url: string): Promise<RobotsDecision> };
  fetcher: PageFetcher;
  /**
   * Tried once when `fetcher` cannot read the page or robots.txt does not allow it to
   * (docs/DECISIONS.md Y). Null or absent: there is no second try. `linkedIn` admits LinkedIn job
   * and post pages, which only the fallback opens.
   */
  fallback?: { fetcher: PageFetcher; linkedIn: boolean } | null;
  /** Finds where a lnkd.in link leads. Absent: those links stay restricted. */
  resolveShortLink?: ShortLinkResolver;
  /**
   * The AI help the task's owner has unlocked with their own key, or null. Asked whenever the
   * page leaves a field empty, and only ever fills empty fields. Must not throw. Null here when AI is not configured at all.
   */
  aiFor: ((userId: string) => Promise<GeminiExtractor | null>) | null;
  extraRestrictedDomains: readonly string[];
  /** Widens the allowed ports. Tests only (a local fixture server); production leaves it unset. */
  allowedPorts?: ReadonlySet<string>;
  now?: () => Date;
  /** Announces that a stored task changed. Best effort: a failure never affects the task. */
  notify?: (taskId: string) => Promise<void>;
  /** Receives task id, stage and host only: never URLs with queries, page text or secrets. */
  log?: (event: { taskId: string; stage: string; host?: string; outcome?: string; fetcher?: FetcherName }) => void;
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
  constructor(public readonly code: ExtractionErrorCode) {
    super(code);
  }
}

const ACCESS_DENIED_STATUSES = new Set([401, 403, 429, 999]);
/** Failures to read a page. A refused URL is never among them, so it is never tried again. */
const FALLBACK_CODES: ReadonlySet<ExtractionErrorCode> = new Set([
  'ACCESS_RESTRICTED',
  'NAVIGATION_FAILED',
  'PAGE_TIMEOUT',
  'NOTHING_EXTRACTED',
]);

type Authorize = (url: string) => Promise<ExtractionErrorCode | null>;

interface Draft {
  data: ExtractedJobData;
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

  const fallback = deps.fallback ?? null;
  const checkTarget = (url: string, allowLinkedIn: boolean): UrlCheck =>
    checkUrl(url, {
      extraRestrictedDomains: deps.extraRestrictedDomains,
      allowedPorts: deps.allowedPorts,
      allowLinkedIn,
    });

  /** The page to read: the submitted URL, or for a lnkd.in link the place it leads to. */
  async function findTarget(): Promise<UrlCheck> {
    const submitted = checkTarget(sourceUrl, fallback?.linkedIn ?? false);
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

  /** Whether the latest refusal came from robots.txt, which stops Playwright but not the fallback. */
  let refusedByRobots = false;
  const authorize: Authorize = async (url) => {
    refusedByRobots = false;
    const refusal = guardFailureCode(guard(url));
    if (refusal) {
      return refusal;
    }
    const code = robotsFailureCode(await deps.robots.check(url));
    refusedByRobots = code === 'SITE_RESTRICTED';
    return code;
  };
  const authorizeFallback: Authorize = (url) => {
    const refusal = guardFailureCode(guard(url));
    // LinkedIn answers with its sign-in page when it does not want to show the one asked for.
    return Promise.resolve(isLinkedIn && refusal === 'SITE_RESTRICTED' ? 'ACCESS_RESTRICTED' : refusal);
  };

  /** Opens the page with one fetcher and reads the draft. Throws when there is none. */
  async function readPage(name: FetcherName, fetcher: PageFetcher, allow: Authorize): Promise<Draft> {
    await stage('OPENING_PAGE', undefined, name);
    const page = await fetcher.fetch(pageUrl, allow);

    // The page may have redirected somewhere that is not allowed; check where it ended up.
    const landed = await allow(page.finalUrl);
    if (landed) {
      throw new TaskFailure(landed);
    }
    if (ACCESS_DENIED_STATUSES.has(page.status)) {
      throw new TaskFailure('ACCESS_RESTRICTED');
    }
    if (page.status < 200 || page.status >= 300) {
      throw new TaskFailure('NAVIGATION_FAILED');
    }

    await stage('EXTRACTING_METADATA');
    const extraction = isLinkedIn ? extractFromLinkedIn(page.html) : extractFromHtml(page.html);
    if (!extraction || (!isLinkedIn && looksLikeAccessBarrier(page.html, extraction.hasJobPosting))) {
      throw new TaskFailure('ACCESS_RESTRICTED');
    }

    await stage('NORMALIZING');
    let data: ExtractedJobData = extraction.data;
    if (deps.aiFor && hasAiGaps(data) && extraction.pageText !== '') {
      const ai = await deps.aiFor(ownerId);
      const answer = await ai?.extract(extraction.pageText);
      if (answer) {
        data = mergeAiFields(data, answer.fields, answer.model);
      }
    }

    const validated = extractedJobDataSchema.parse(data);
    if (!hasUsefulContent(validated)) {
      throw new TaskFailure('NOTHING_EXTRACTED');
    }
    return { data: validated, finalUrl: page.finalUrl };
  }

  function canFallBack(error: unknown): boolean {
    if (!(error instanceof TaskFailure || error instanceof PageFetchError)) {
      return false;
    }
    // A crashed browser gets its retry first.
    if (error instanceof PageFetchError && error.transient && options.attempt < options.maxAttempts) {
      return false;
    }
    return FALLBACK_CODES.has(error.code) || (error.code === 'SITE_RESTRICTED' && refusedByRobots);
  }

  async function readWithPlaywright(): Promise<Draft | null> {
    try {
      return await readPage('playwright', deps.fetcher, authorize);
    } catch (error) {
      if (!fallback || !canFallBack(error)) {
        throw error;
      }
      return null;
    }
  }

  try {
    const refusal = guardFailureCode(target) ?? (isLinkedIn ? null : await authorize(pageUrl));
    if (refusal && !(fallback && refusedByRobots)) {
      throw new TaskFailure(refusal);
    }
    await stage('URL_VALIDATED', new URL(pageUrl).hostname);

    let draft = isLinkedIn || refusal ? null : await readWithPlaywright();
    if (!draft) {
      if (!fallback) {
        throw new TaskFailure('SITE_RESTRICTED');
      }
      draft = await readPage('crawl4ai', fallback.fetcher, authorizeFallback);
    }

    log({ taskId, stage: 'COMPLETED', outcome: draft.data.usedAi ? 'ai' : 'page' });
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
