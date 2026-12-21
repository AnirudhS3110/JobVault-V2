import type { BrowserContext, Frame, Page, Response } from 'playwright';
import { classifyBrowserError, type BrowserHost } from './browser-host.js';
import type { ExtractionErrorCode } from './extraction.model.js';
import { PageFetchError, type FetchedPage, type PageFetcher } from './extraction.processor.js';
import { startGuardedProxy, type GuardedProxy, type GuardedProxyOptions } from './guarded-proxy.js';
import { classifyLinkedInUrl } from './url-guard.js';

/**
 * The Chrome page reader (docs/superpowers/specs/2026-12-22-built-in-browser-design.md).
 * The browser requests the page itself, through a per-task guarded proxy, so every connection is
 * checked. No stealth, no cookies, no sign-ins: a fresh context per page, closed afterwards.
 */

export interface ChromeWaits {
  minTextChars: number;
  steadyMs: number;
  earliestMs: number;
  latestMs: number;
  retryAfterMs: number;
}

export interface ChromeReaderOptions {
  host: BrowserHost;
  navigationTimeoutMs?: number;
  taskTimeoutMs?: number;
  extraRestrictedDomains?: readonly string[];
  /** Admit LinkedIn's hosts for a task whose page is a LinkedIn job or post. */
  linkedIn?: boolean;
  /** Tests only: a local server, and short waits. */
  proxy?: Pick<GuardedProxyOptions, 'dns' | 'allowedPorts'>;
  waits?: Partial<ChromeWaits>;
}

export interface TextProbe {
  readLength(): Promise<number>;
  sleep(ms: number): Promise<void>;
  now(): number;
}

const DEFAULT_NAVIGATION_TIMEOUT_MS = 20_000;
const DEFAULT_TASK_TIMEOUT_MS = 60_000;
const READ_INTERVAL_MS = 200;
const FRAME_MIN_TEXT_CHARS = 200;
const HTML_CONTENT_TYPE = /^(text\/html|application\/xhtml\+xml)\b/i;
const DEFAULT_WAITS: ChromeWaits = {
  minTextChars: 500,
  steadyMs: 1000,
  earliestMs: 1500,
  latestMs: 11_000,
  retryAfterMs: 6000,
};
const PLATFORM_NAMES: Record<string, string> = {
  win32: 'Windows NT 10.0; Win64; x64',
  darwin: 'Macintosh; Intel Mac OS X 10_15_7',
  linux: 'X11; Linux x86_64',
};

/** An ordinary Chrome user agent string, with the real major version and platform. */
export function chromeUserAgent(version: string, platform: NodeJS.Platform = process.platform): string {
  const major = version.split('.')[0] ?? version;
  const description = PLATFORM_NAMES[platform] ?? 'X11; Linux x86_64';
  return `Mozilla/5.0 (${description}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`;
}

/** A Retry-After value of 1 to 10 whole seconds, otherwise the short default. */
export function parseRetryAfterMs(header: string | null | undefined, defaultMs: number): number {
  const trimmed = (header ?? '').trim();
  if (!/^\d+$/.test(trimmed)) {
    return defaultMs;
  }
  const seconds = Number(trimmed);
  return seconds >= 1 && seconds <= 10 ? seconds * 1000 : defaultMs;
}

/** True only for a LinkedIn task whose asked-for address is a LinkedIn job or post. */
export function allowsLinkedInHosts(linkedIn: boolean | undefined, url: string): boolean {
  if (!linkedIn) {
    return false;
  }
  try {
    return classifyLinkedInUrl(new URL(url)) !== null;
  } catch {
    return false;
  }
}

export function resolveChromeWaits(waits: Partial<ChromeWaits> = {}): ChromeWaits {
  return {
    minTextChars: waits.minTextChars ?? DEFAULT_WAITS.minTextChars,
    steadyMs: waits.steadyMs ?? DEFAULT_WAITS.steadyMs,
    earliestMs: waits.earliestMs ?? DEFAULT_WAITS.earliestMs,
    latestMs: waits.latestMs ?? DEFAULT_WAITS.latestMs,
    retryAfterMs: waits.retryAfterMs ?? DEFAULT_WAITS.retryAfterMs,
  };
}

/**
 * Reads the page text length every 200 ms. Done when it is at least `minTextChars` and has not
 * changed for `steadyMs`, but not before `earliestMs` and never later than `latestMs`. A failed
 * read counts as 0. Returns the last length read.
 */
export async function waitForSteadyText(probe: TextProbe, waits: ChromeWaits): Promise<number> {
  const started = probe.now();
  let last = -1;
  let since = started;
  let length: number;
  for (;;) {
    try {
      length = await probe.readLength();
      if (!Number.isFinite(length) || length < 0) {
        length = 0;
      }
    } catch {
      length = 0;
    }
    const now = probe.now();
    if (length !== last) {
      last = length;
      since = now;
    }
    const spent = now - started;
    const steady = now - since;
    if (length >= waits.minTextChars && steady >= waits.steadyMs && spent >= waits.earliestMs) {
      return length;
    }
    if (spent >= waits.latestMs) {
      return length;
    }
    await probe.sleep(Math.min(READ_INTERVAL_MS, waits.latestMs - spent));
  }
}

interface ReadResult {
  page: FetchedPage;
  /** Set only for a 429 answer: how long to wait before the one retry. */
  retryAfterMs: number | null;
}

interface ActiveResources {
  context: BrowserContext | null;
  proxy: GuardedProxy | null;
  stopped: boolean;
}

async function frameBody(frame: Frame): Promise<{ html: string } | null> {
  try {
    const text: unknown = await frame.evaluate('document.body ? document.body.innerText : ""');
    if (typeof text !== 'string' || text.length < FRAME_MIN_TEXT_CHARS) {
      return null;
    }
    const html: unknown = await frame.evaluate('document.body ? document.body.innerHTML : ""');
    return typeof html === 'string' ? { html } : null;
  } catch {
    return null;
  }
}

/** Adds the body HTML of each readable child frame that shows enough text, before </body>. */
async function appendFrameBodies(page: Page, html: string): Promise<string> {
  const mainFrame = page.mainFrame();
  const sections: string[] = [];
  for (const frame of page.frames()) {
    if (frame === mainFrame) {
      continue;
    }
    const body = await frameBody(frame);
    if (body) {
      sections.push(`<section>${body.html}</section>`);
    }
  }
  if (sections.length === 0) {
    return html;
  }
  const addition = sections.join('');
  const closing = html.lastIndexOf('</body>');
  return closing === -1 ? `${html}${addition}` : `${html.slice(0, closing)}${addition}${html.slice(closing)}`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function createChromeReader(options: ChromeReaderOptions): PageFetcher {
  const navigationTimeout = options.navigationTimeoutMs ?? DEFAULT_NAVIGATION_TIMEOUT_MS;
  const taskTimeout = options.taskTimeoutMs ?? DEFAULT_TASK_TIMEOUT_MS;
  const waits = resolveChromeWaits(options.waits);

  async function readOnce(
    url: string,
    allowLinkedInHosts: boolean,
    version: string,
    state: ActiveResources,
  ): Promise<ReadResult> {
    if (state.stopped) {
      throw new PageFetchError('PAGE_TIMEOUT');
    }
    const proxy = await startGuardedProxy({
      ...options.proxy,
      extraRestrictedDomains: options.extraRestrictedDomains,
      allowLinkedInHosts,
    });
    if (state.stopped) {
      await proxy.close().catch(() => undefined);
      throw new PageFetchError('PAGE_TIMEOUT');
    }
    state.proxy = proxy;
    let context: BrowserContext | null = null;
    try {
      try {
        context = await options.host.newContext({
          proxy: { server: `http://127.0.0.1:${proxy.port}`, bypass: '<-loopback>' },
          userAgent: chromeUserAgent(version),
          acceptDownloads: false,
          serviceWorkers: 'block',
          viewport: { width: 1280, height: 800 },
        });
      } catch (error) {
        throw classifyBrowserError(error) ?? error;
      }
      if (state.stopped) {
        await context.close().catch(() => undefined);
        throw new PageFetchError('PAGE_TIMEOUT');
      }
      state.context = context;

      const page = await context.newPage();
      context.on('page', (popup) => {
        if (popup !== page) {
          void popup.close().catch(() => undefined);
        }
      });

      let response: Response | null;
      try {
        response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: navigationTimeout });
      } catch (error) {
        if (proxy.stats().exceeded) {
          throw new PageFetchError('NAVIGATION_FAILED');
        }
        if (error instanceof PageFetchError) {
          throw error;
        }
        throw classifyBrowserError(error) ?? error;
      }
      if (proxy.stats().exceeded) {
        throw new PageFetchError('NAVIGATION_FAILED');
      }
      if (!response) {
        throw new PageFetchError('NAVIGATION_FAILED');
      }
      if (!HTML_CONTENT_TYPE.test((await response.headerValue('content-type')) ?? '')) {
        throw new PageFetchError('UNSUPPORTED_CONTENT');
      }

      const status = response.status();
      let html: string;
      if (status >= 200 && status < 300) {
        const length = await waitForSteadyText(
          {
            readLength: async () => {
              const value: unknown = await page.evaluate('document.body ? document.body.innerText.length : 0');
              return typeof value === 'number' ? value : 0;
            },
            sleep,
            now: () => Date.now(),
          },
          waits,
        );
        html = await page.content();
        if (length < waits.minTextChars) {
          html = await appendFrameBodies(page, html);
        }
      } else {
        html = await page.content();
      }
      if (proxy.stats().exceeded) {
        throw new PageFetchError('NAVIGATION_FAILED');
      }
      const retryAfterMs =
        status === 429
          ? parseRetryAfterMs(await response.headerValue('retry-after'), waits.retryAfterMs)
          : null;
      // Read last: a page can move on by script while it is waited for.
      return { page: { html, finalUrl: page.url(), status }, retryAfterMs };
    } catch (error) {
      if (proxy.stats().exceeded) {
        throw new PageFetchError('NAVIGATION_FAILED');
      }
      if (error instanceof PageFetchError) {
        throw error;
      }
      throw classifyBrowserError(error) ?? error;
    } finally {
      if (context) {
        if (state.context === context) {
          state.context = null;
          await context.close().catch(() => undefined);
        }
      }
      if (state.proxy === proxy) {
        state.proxy = null;
        await proxy.close().catch(() => undefined);
      }
    }
  }

  async function fetchPage(
    url: string,
    authorize: (url: string) => Promise<ExtractionErrorCode | null>,
  ): Promise<FetchedPage> {
    const refusal = await authorize(url);
    if (refusal) {
      throw new PageFetchError(refusal);
    }
    const allowLinkedInHosts = allowsLinkedInHosts(options.linkedIn, url);
    const deadline = Date.now() + taskTimeout;
    const state: ActiveResources = { context: null, proxy: null, stopped: false };
    let deadlineTimer: NodeJS.Timeout | undefined;
    const hardDeadline = new Promise<never>((_resolve, reject) => {
      deadlineTimer = setTimeout(() => {
        state.stopped = true;
        reject(new PageFetchError('PAGE_TIMEOUT'));
      }, taskTimeout);
    });

    async function run(): Promise<FetchedPage> {
      let version: string;
      try {
        version = await options.host.version();
      } catch (error) {
        throw classifyBrowserError(error) ?? error;
      }
      const first = await readOnce(url, allowLinkedInHosts, version, state);
      if (first.retryAfterMs === null || first.page.status !== 429) {
        return first.page;
      }
      const remaining = deadline - Date.now();
      if (remaining <= first.retryAfterMs + navigationTimeout) {
        return first.page;
      }
      await sleep(first.retryAfterMs);
      if (state.stopped) {
        throw new PageFetchError('PAGE_TIMEOUT');
      }
      const second = await readOnce(url, allowLinkedInHosts, version, state);
      return second.page;
    }

    try {
      return await Promise.race([run(), hardDeadline]);
    } finally {
      clearTimeout(deadlineTimer);
      state.stopped = true;
      const context = state.context;
      const proxy = state.proxy;
      state.context = null;
      state.proxy = null;
      await context?.close().catch(() => undefined);
      await proxy?.close().catch(() => undefined);
    }
  }

  return { fetch: fetchPage };
}
