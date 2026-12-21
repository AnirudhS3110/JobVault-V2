import { errors, type BrowserContext, type Route } from 'playwright';
import { classifyBrowserError, createBrowserHost, type BrowserHost } from './browser-host.js';
import type { ExtractionErrorCode } from './extraction.model.js';
import { PageFetchError, type FetchedPage, type PageFetcher } from './extraction.processor.js';
import { CRAWLER_USER_AGENT } from './guarded-http.js';
import { startGuardedProxy, type GuardedProxyOptions } from './guarded-proxy.js';
import { checkUrl } from './url-guard.js';

/**
 * Opens one page in Chromium and returns its HTML. Safety, in layers:
 *  1. `authorize` (restricted domains, robots.txt) runs for the first URL and every main-frame
 *     redirect hop before the browser requests it.
 *  2. Every other request is checked against the URL guard here, and images, media and fonts are
 *     never loaded.
 *  3. All traffic goes through a per-task guarded proxy that resolves and validates addresses
 *     itself, so DNS rebinding cannot reach internal services (docs/DECISIONS.md J6).
 * No cookies, no stored sessions, no stealth: a fresh context per task, closed afterwards. A
 * login wall, CAPTCHA or bot challenge is reported, never worked around.
 */

export interface PlaywrightFetcherOptions {
  /** The shared browser. When absent, this fetcher starts and closes its own host. */
  host?: BrowserHost;
  navigationTimeoutMs?: number;
  taskTimeoutMs?: number;
  /** Main-frame redirects allowed before the task fails. */
  maxRedirects?: number;
  maxBytesPerTask?: number;
  extraRestrictedDomains?: readonly string[];
  /** Widen the network policy. Production leaves this empty; tests use it for a local server. */
  proxy?: Pick<GuardedProxyOptions, 'dns' | 'allowedPorts'>;
}

export interface ClosablePageFetcher extends PageFetcher {
  close(): Promise<void>;
}

const DEFAULT_NAVIGATION_TIMEOUT_MS = 20_000;
const DEFAULT_TASK_TIMEOUT_MS = 60_000;
const DEFAULT_MAX_REDIRECTS = 5;
const SETTLE_TIMEOUT_MS = 4_000;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const SKIPPED_RESOURCES = new Set(['image', 'media', 'font']);
const HTML_CONTENT_TYPE = /^(text\/html|application\/xhtml\+xml)\b/i;

/** What a single fetch learned along the way. */
interface TaskState {
  /** Set when a request was refused, so the failure can be reported as that reason. */
  failure: ExtractionErrorCode | null;
  context: BrowserContext | null;
  authorize: (url: string) => Promise<ExtractionErrorCode | null>;
}

export function createPlaywrightFetcher(options: PlaywrightFetcherOptions = {}): ClosablePageFetcher {
  const navigationTimeout = options.navigationTimeoutMs ?? DEFAULT_NAVIGATION_TIMEOUT_MS;
  const taskTimeout = options.taskTimeoutMs ?? DEFAULT_TASK_TIMEOUT_MS;
  const maxRedirects = options.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
  const host = options.host ?? createBrowserHost();

  /**
   * Playwright does not route the redirect legs of a navigation, so redirects are followed here,
   * one request at a time with automatic redirects off, and every hop goes through `authorize`
   * before it is requested. The proxy still guards the connection itself (route.fetch uses the
   * context's proxy). With no redirect the response is handed to the browser as it is; with
   * redirects the browser is sent straight to the last validated URL.
   */
  async function handleMainFrameNavigation(route: Route, first: string, state: TaskState): Promise<void> {
    const refuse = (code: ExtractionErrorCode): Promise<void> => {
      state.failure ??= code;
      return route.abort();
    };
    const authorize = state.authorize;
    try {
      const firstRefusal = await authorize(first);
      if (firstRefusal) {
        return await refuse(firstRefusal);
      }
      let current = first;
      let response = await route.fetch({ maxRedirects: 0, timeout: navigationTimeout });
      for (let hop = 1; REDIRECT_STATUSES.has(response.status()); hop += 1) {
        const location = response.headers()['location'];
        if (!location || hop > maxRedirects) {
          return await refuse('NAVIGATION_FAILED');
        }
        current = new URL(location, current).href;
        const refusal = await authorize(current);
        if (refusal) {
          return await refuse(refusal);
        }
        response = await route.fetch({ url: current, maxRedirects: 0, timeout: navigationTimeout });
      }
      if (current === first) {
        return await route.fulfill({ response });
      }
      return await route.fulfill({ status: 302, headers: { location: current }, body: '' });
    } catch (error) {
      return refuse(error instanceof errors.TimeoutError ? 'PAGE_TIMEOUT' : 'NAVIGATION_FAILED');
    }
  }

  async function run(
    url: string,
    proxyPort: number,
    state: TaskState,
  ): Promise<FetchedPage> {
    const context = await host.newContext({
      proxy: { server: `http://127.0.0.1:${proxyPort}`, bypass: '<-loopback>' },
      userAgent: CRAWLER_USER_AGENT,
      acceptDownloads: false,
      serviceWorkers: 'block',
      viewport: { width: 1280, height: 800 },
    });
    state.context = context;
    try {
      const page = await context.newPage();
      context.on('page', (popup) => {
        if (popup !== page) {
          void popup.close();
        }
      });

      await page.route('**/*', async (route) => {
        const request = route.request();
        const target = request.url();
        if (SKIPPED_RESOURCES.has(request.resourceType())) {
          return route.abort();
        }
        if (target.startsWith('data:') || target === 'about:blank') {
          return route.continue();
        }
        if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
          return handleMainFrameNavigation(route, target, state);
        }
        const check = checkUrl(target, {
          extraRestrictedDomains: options.extraRestrictedDomains,
          allowedPorts: options.proxy?.allowedPorts,
        });
        return check.ok ? route.continue() : route.abort();
      });

      const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: navigationTimeout });
      if (state.failure) {
        throw new PageFetchError(state.failure);
      }
      if (!response) {
        throw new PageFetchError('NAVIGATION_FAILED');
      }
      if (!HTML_CONTENT_TYPE.test((await response.headerValue('content-type')) ?? '')) {
        throw new PageFetchError('UNSUPPORTED_CONTENT');
      }
      // Give script-rendered pages a moment to settle; a page that never goes idle is still read.
      await page.waitForLoadState('networkidle', { timeout: SETTLE_TIMEOUT_MS }).catch(() => undefined);

      return { html: await page.content(), finalUrl: page.url(), status: response.status() };
    } finally {
      await context.close().catch(() => undefined);
    }
  }

  async function fetchPage(
    url: string,
    authorize: (url: string) => Promise<ExtractionErrorCode | null>,
  ): Promise<FetchedPage> {
    const proxy = await startGuardedProxy({
      ...options.proxy,
      extraRestrictedDomains: options.extraRestrictedDomains,
      maxBytes: options.maxBytesPerTask,
    });
    const state: TaskState = { failure: null, context: null, authorize };
    let deadline: NodeJS.Timeout | undefined;
    try {
      const hardDeadline = new Promise<never>((_resolve, reject) => {
        deadline = setTimeout(() => reject(new PageFetchError('PAGE_TIMEOUT')), taskTimeout);
      });
      return await Promise.race([run(url, proxy.port, state), hardDeadline]);
    } catch (error) {
      if (error instanceof PageFetchError) {
        throw error;
      }
      if (state.failure) {
        throw new PageFetchError(state.failure);
      }
      if (proxy.stats().exceeded) {
        throw new PageFetchError('NAVIGATION_FAILED');
      }
      throw classifyBrowserError(error) ?? error;
    } finally {
      clearTimeout(deadline);
      // After a hard deadline the page may still be loading; closing the context stops it.
      await state.context?.close().catch(() => undefined);
      await proxy.close();
    }
  }

  return {
    fetch: fetchPage,
    close: () => host.close(),
  };
}
