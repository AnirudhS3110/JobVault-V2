import { z } from 'zod';
import { PageFetchError, type FetchedPage, type PageFetcher } from './extraction.processor.js';
import { resolvePublicAddresses, UnsafeAddressError, type GuardedDnsDeps } from './guarded-dns.js';

/**
 * The fallback page reader (docs/DECISIONS.md Y): asks a self-hosted Crawl4AI container for the
 * HTML of a page Playwright could not read. It only fetches; parsing and validation are shared.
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
const SETTLE_SECONDS = 2;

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

export function createCrawl4aiFetcher(options: Crawl4aiFetcherOptions): PageFetcher {
  const baseUrl = options.baseUrl.replace(/\/+$/, '');
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxResponseBytes = options.maxResponseBytes ?? DEFAULT_MAX_RESPONSE_BYTES;
  const request = options.request ?? fetch;
  const report = options.onEvent ?? (() => undefined);
  let versionChecked = false;
  let queue: Promise<unknown> = Promise.resolve();

  /** One request at a time, to stay light on the sites and on the container. */
  function inTurn<T>(work: () => Promise<T>): Promise<T> {
    const turn = queue.then(work);
    queue = turn.catch(() => undefined);
    return turn;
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
    const health = healthSchema.safeParse(await call('/health', { method: 'GET' }, signal));
    if (!health.success || !isSupportedVersion(health.data.version)) {
      report('unsupported_version');
      throw new PageFetchError('WORKER_ERROR');
    }
    versionChecked = true;
  }

  async function crawl(url: string): Promise<FetchedPage> {
    const signal = AbortSignal.timeout(timeoutMs);
    await assertSupportedVersion(signal);
    const answer = crawlSchema.safeParse(
      await call(
        '/crawl',
        {
          method: 'POST',
          headers: { authorization: `Bearer ${options.token}`, 'content-type': 'application/json' },
          body: JSON.stringify({
            urls: [url],
            browser_config: { headless: true },
            crawler_config: {
              cache_mode: 'bypass',
              page_timeout: timeoutMs - ANSWER_MARGIN_MS,
              delay_before_return_html: SETTLE_SECONDS,
            },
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

  return {
    /**
     * `authorize` runs for the submitted URL only: the container follows redirects itself, so the
     * processor checks the final URL before it uses the page.
     */
    fetch: (url, authorize) =>
      inTurn(async () => {
        const refusal = await authorize(url);
        if (refusal) {
          throw new PageFetchError(refusal);
        }
        await assertPublicHost(url);
        return crawl(url);
      }),
  };
}
