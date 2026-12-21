import { z } from 'zod';
import { PageFetchError, type FetchedPage, type PageFetcher } from './extraction.processor.js';
import { resolvePublicAddresses, UnsafeAddressError, type GuardedDnsDeps } from './guarded-dns.js';
import { htmlToText } from './page-text.js';

/**
 * The backup of the chrome reader (docs/DECISIONS.md Y10): asks a self-hosted Crawl4AI container for
 * the HTML of a page. It only fetches; parsing and validation are shared.
 *
 * SSRF: the container does its own networking and refuses a proxy set per request, so our guarded
 * proxy cannot sit in front of it. Instead the host is resolved here and every address must be
 * public, and from version 0.9 Crawl4AI sends all browser traffic through its own pinning proxy,
 * which refuses non-public addresses on redirects and subresources too. An older version has no
 * such proxy, so it is never used.
 *
 * No cookies, accounts or stealth options are sent. The browser identity is Crawl4AI's default.
 */

export type Crawl4aiEvent = 'unreachable' | 'unauthorized' | 'unsupported_version' | 'http_error' | 'bad_response';

export interface Crawl4aiFetcherOptions {
  baseUrl: string;
  token: string;
  timeoutMs?: number;
  maxResponseBytes?: number;
  /** At most this many pages are requested at once; the rest wait in order. */
  concurrency?: number;
  /** Operator-facing problems with the container itself. Never carries URLs or secrets. */
  onEvent?: (event: Crawl4aiEvent) => void;
  /** Replaced in tests. */
  dns?: GuardedDnsDeps;
  request?: typeof fetch;
}

const DEFAULT_TIMEOUT_MS = 45_000;
/** The answer repeats the page as HTML, cleaned HTML and Markdown, so it is larger than the page. */
const DEFAULT_MAX_RESPONSE_BYTES = 32 * 1024 * 1024;
const MINIMUM_VERSION = [0, 9] as const;
/** Time left for Crawl4AI to answer after its own page timeout. */
const ANSWER_MARGIN_MS = 5_000;
/** Lets script-rendered pages settle before their HTML is read. */
const SETTLE_SECONDS = 3;
/** A script-built page may still be empty after the first settle. Asked once more with this delay. */
const SECOND_LOOK_SETTLE_SECONDS = 8;
/** Crawl4AI's report for a page that is still an empty script shell, not a bot wall. */
const STRUCTURAL_MARKER = 'Structural:';
/** A 2xx page with less readable text than this may still be filling in. */
const SHORT_TEXT_CHARS = 500;
/** Only the start of a very large page is measured. */
const TEXT_SAMPLE_CHARS = 2_000_000;

const healthSchema = z.object({ version: z.string() });
const crawlSchema = z.object({
  results: z
    .array(
      z.object({
        success: z.boolean(),
        html: z.string().nullish(),
        status_code: z.number().int().nullish(),
        redirected_url: z.string().nullish(),
        redirected_status_code: z.number().int().nullish(),
        error_message: z.string().nullish(),
      }),
    )
    .min(1),
});

function isSupportedVersion(version: string): boolean {
  const match = /^(\d+)\.(\d+)/.exec(version);
  if (!match) {
    return false;
  }
  const [major, minor] = [Number(match[1]), Number(match[2])];
  return major > MINIMUM_VERSION[0] || (major === MINIMUM_VERSION[0] && minor >= MINIMUM_VERSION[1]);
}

/** Reads a body up to `maxBytes`; null when it is larger. */
async function readCapped(response: Response, maxBytes: number): Promise<string | null> {
  if (!response.body) {
    return '';
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  const reader = (response.body as ReadableStream<Uint8Array>).getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      return Buffer.concat(chunks).toString('utf8');
    }
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

type CrawlResult = z.infer<typeof crawlSchema>['results'][number];

export function createCrawl4aiFetcher(options: Crawl4aiFetcherOptions): PageFetcher {
  const baseUrl = options.baseUrl.replace(/\/+$/, '');
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxResponseBytes = options.maxResponseBytes ?? DEFAULT_MAX_RESPONSE_BYTES;
  const concurrency = Math.max(1, Math.floor(options.concurrency ?? 1));
  const request = options.request ?? fetch;
  const report = options.onEvent ?? (() => undefined);
  let versionChecked = false;
  let versionCheck: Promise<void> | null = null;
  let active = 0;
  const waiting: (() => void)[] = [];

  /** At most `concurrency` pages at once, to stay light on the sites and on the container. */
  function acquireSlot(): Promise<void> {
    if (active < concurrency) {
      active += 1;
      return Promise.resolve();
    }
    return new Promise((resolve) => waiting.push(resolve));
  }

  function releaseSlot(): void {
    const next = waiting.shift();
    if (next) {
      next();
    } else {
      active -= 1;
    }
  }

  async function withSlot<T>(work: () => Promise<T>): Promise<T> {
    await acquireSlot();
    try {
      return await work();
    } finally {
      releaseSlot();
    }
  }

  async function assertPublicHost(url: string): Promise<void> {
    try {
      await resolvePublicAddresses(new URL(url).hostname, options.dns);
    } catch (error) {
      throw new PageFetchError(error instanceof UnsafeAddressError ? 'URL_BLOCKED' : 'NAVIGATION_FAILED');
    }
  }

  /** Calls the container. Its own error text can quote the page URL, so it is never passed on. */
  async function call(path: string, init: RequestInit, signal: AbortSignal): Promise<unknown> {
    let response: Response;
    let body: string | null;
    try {
      // Redirects are refused so the token can never be sent anywhere else.
      response = await request(`${baseUrl}${path}`, { ...init, redirect: 'error', signal });
      body = await readCapped(response, maxResponseBytes);
    } catch {
      if (signal.aborted) {
        throw new PageFetchError('PAGE_TIMEOUT');
      }
      report('unreachable');
      throw new PageFetchError('NAVIGATION_FAILED');
    }
    if (response.status === 401 || response.status === 403) {
      report('unauthorized');
      throw new PageFetchError('WORKER_ERROR');
    }
    if (!response.ok) {
      report('http_error');
      throw new PageFetchError('NAVIGATION_FAILED');
    }
    if (body === null) {
      throw new PageFetchError('UNSUPPORTED_CONTENT');
    }
    return parseJson(body);
  }

  async function assertSupportedVersion(signal: AbortSignal): Promise<void> {
    if (versionChecked) {
      return;
    }
    versionCheck ??= call('/health', { method: 'GET' }, signal)
      .then((body) => {
        const health = healthSchema.safeParse(body);
        if (!health.success || !isSupportedVersion(health.data.version)) {
          report('unsupported_version');
          throw new PageFetchError('WORKER_ERROR');
        }
        versionChecked = true;
      })
      .finally(() => {
        versionCheck = null;
      });
    await versionCheck;
  }

  function crawlerConfig(delaySeconds: number) {
    return {
      cache_mode: 'bypass',
      page_timeout: timeoutMs - ANSWER_MARGIN_MS,
      delay_before_return_html: delaySeconds,
      remove_consent_popups: true,
      process_iframes: true,
      flatten_shadow_dom: true,
    };
  }

  async function ask(url: string, delaySeconds: number, signal: AbortSignal): Promise<CrawlResult> {
    const answer = crawlSchema.safeParse(
      await call(
        '/crawl',
        {
          method: 'POST',
          headers: { authorization: `Bearer ${options.token}`, 'content-type': 'application/json' },
          body: JSON.stringify({
            urls: [url],
            browser_config: { headless: true },
            crawler_config: crawlerConfig(delaySeconds),
          }),
        },
        signal,
      ),
    );
    const result = answer.success ? answer.data.results[0] : undefined;
    if (!result) {
      report('bad_response');
      throw new PageFetchError('NAVIGATION_FAILED');
    }
    return result;
  }

  function isSuccessfulStatus(result: CrawlResult): boolean {
    const status = result.redirected_status_code ?? result.status_code ?? null;
    return status === null || (status >= 200 && status < 300);
  }

  function isLoadedPage(result: CrawlResult): boolean {
    const status = result.redirected_status_code ?? result.status_code ?? null;
    return result.success && status !== null && status >= 200 && status < 300;
  }

  function readableTextLength(result: CrawlResult): number {
    try {
      return htmlToText((result.html ?? '').slice(0, TEXT_SAMPLE_CHARS)).length;
    } catch (error) {
      if (error instanceof RangeError) {
        return Infinity; // Nested too deeply to read: readJobPage says so, and waiting would not help.
      }
      throw error;
    }
  }

  /** Crawl4AI's empty script shell report, which is worth one more look; not a real refusal. */
  function isStructural(result: CrawlResult): boolean {
    return !result.success && isSuccessfulStatus(result) && (result.error_message ?? '').includes(STRUCTURAL_MARKER);
  }

  function readResult(result: CrawlResult, url: string): FetchedPage {
    const status = result.redirected_status_code ?? result.status_code ?? null;
    const reason = result.error_message ?? '';
    if (!result.success && (status === null || (status >= 200 && status < 300))) {
      // Crawl4AI names a bot wall or a timeout only in its message.
      if (/blocked by anti-bot/i.test(reason)) {
        throw new PageFetchError('ACCESS_RESTRICTED');
      }
      throw new PageFetchError(/timeout/i.test(reason) ? 'PAGE_TIMEOUT' : 'NAVIGATION_FAILED');
    }
    if (status === null) {
      throw new PageFetchError('NAVIGATION_FAILED');
    }
    return { html: result.html ?? '', finalUrl: result.redirected_url ?? url, status };
  }

  async function crawl(url: string): Promise<FetchedPage> {
    const signal = AbortSignal.timeout(timeoutMs);
    await assertSupportedVersion(signal);
    const first = await ask(url, SETTLE_SECONDS, signal);
    if (isStructural(first)) {
      const second = await ask(url, SECOND_LOOK_SETTLE_SECONDS, signal);
      if (isStructural(second)) {
        throw new PageFetchError('ACCESS_RESTRICTED');
      }
      return readResult(second, url);
    }
    if (isLoadedPage(first)) {
      const firstLength = readableTextLength(first);
      if (firstLength < SHORT_TEXT_CHARS) {
        try {
          const second = await ask(url, SECOND_LOOK_SETTLE_SECONDS, signal);
          if (isLoadedPage(second) && readableTextLength(second) > firstLength) {
            return readResult(second, url);
          }
        } catch {
          // A failed second look keeps the first answer.
        }
      }
    }
    return readResult(first, url);
  }

  return {
    /**
     * `authorize` runs for the submitted URL only: the container follows redirects itself, so the
     * processor checks the final URL before it uses the page.
     */
    fetch: (url, authorize) =>
      withSlot(async () => {
        const refusal = await authorize(url);
        if (refusal) {
          throw new PageFetchError(refusal);
        }
        await assertPublicHost(url);
        return crawl(url);
      }),
  };
}
