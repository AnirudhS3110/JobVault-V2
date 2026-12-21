import { chromium, errors, type Browser, type BrowserContext, type BrowserContextOptions } from 'playwright';
import { PageFetchError } from './extraction.processor.js';

/**
 * One shared Chromium for the worker (docs/superpowers/specs/2026-12-22-built-in-browser-design.md).
 * It starts with the first context, is shared by every page, and closes after a quiet spell so the
 * worker gives its memory back. Every page still gets its own fresh context.
 */

export interface BrowserHost {
  /** A fresh context in the shared browser. The caller closes it. */
  newContext(options: BrowserContextOptions): Promise<BrowserContext>;
  /** For example "160.0.7000.1". */
  version(): Promise<string>;
  close(): Promise<void>;
}

const DEFAULT_IDLE_CLOSE_MS = 5 * 60 * 1000;
const LAUNCH_OPTIONS = {
  channel: 'chromium',
  proxy: { server: 'per-context' },
  // The "--force-webrtc-ip-handling-policy" name has no effect in this Chromium version.
  args: ['--blink-settings=imagesEnabled=false', '--webrtc-ip-handling-policy=disable_non_proxied_udp'],
} as const;

const CRASH_MESSAGE = /(browser|page|context|target).*(closed|crashed)|crash/i;

/** Turns a Playwright failure into the task error to report, or null when it is something else. */
export function classifyBrowserError(error: unknown): PageFetchError | null {
  if (error instanceof errors.TimeoutError) {
    return new PageFetchError('PAGE_TIMEOUT');
  }
  const message = error instanceof Error ? error.message : '';
  if (/download is starting/i.test(message)) {
    return new PageFetchError('UNSUPPORTED_CONTENT');
  }
  if (/net::ERR_/.test(message)) {
    return new PageFetchError('NAVIGATION_FAILED');
  }
  if (CRASH_MESSAGE.test(message)) {
    return new PageFetchError('NAVIGATION_FAILED', true);
  }
  return null;
}

export function createBrowserHost(options: { idleCloseMs?: number } = {}): BrowserHost {
  const idleCloseMs = options.idleCloseMs ?? DEFAULT_IDLE_CLOSE_MS;
  let browser: Browser | null = null;
  let starting: Promise<Browser> | null = null;
  let idleTimer: NodeJS.Timeout | null = null;
  /** Contexts in use, plus calls still starting a context or reading the version. */
  let active = 0;
  const liveContexts = new Map<BrowserContext, () => void>();

  function clearIdleTimer(): void {
    if (idleTimer) {
      clearTimeout(idleTimer);
      idleTimer = null;
    }
  }

  function scheduleIdleClose(): void {
    if (active > 0 || !browser) {
      return;
    }
    clearIdleTimer();
    idleTimer = setTimeout(() => {
      idleTimer = null;
      void closeBrowser();
    }, idleCloseMs);
    idleTimer.unref();
  }

  async function closeBrowser(): Promise<void> {
    clearIdleTimer();
    const current = browser;
    browser = null;
    await current?.close().catch(() => undefined);
  }

  function getBrowser(): Promise<Browser> {
    if (browser?.isConnected()) {
      return Promise.resolve(browser);
    }
    if (!starting) {
      starting = chromium
        .launch({ ...LAUNCH_OPTIONS, args: [...LAUNCH_OPTIONS.args] })
        .then((launched) => {
          browser = launched;
          launched.on('disconnected', () => {
            if (browser === launched) {
              browser = null;
            }
            for (const releaseContext of [...liveContexts.values()]) {
              releaseContext();
            }
          });
          return launched;
        })
        .finally(() => {
          starting = null;
        });
    }
    return starting;
  }

  function release(): void {
    active -= 1;
    if (active === 0) {
      scheduleIdleClose();
    }
  }

  return {
    async newContext(contextOptions: BrowserContextOptions): Promise<BrowserContext> {
      active += 1;
      clearIdleTimer();
      try {
        const shared = await getBrowser();
        const context = await shared.newContext(contextOptions);
        let released = false;
        const releaseContext = (): void => {
          if (released) {
            return;
          }
          released = true;
          liveContexts.delete(context);
          release();
        };
        liveContexts.set(context, releaseContext);
        context.once('close', releaseContext);
        return context;
      } catch (error) {
        release();
        throw error;
      }
    },

    async version(): Promise<string> {
      active += 1;
      clearIdleTimer();
      try {
        const shared = await getBrowser();
        return shared.version();
      } finally {
        release();
      }
    },

    async close(): Promise<void> {
      const pending = starting;
      if (pending) {
        await pending.catch(() => undefined);
      }
      await closeBrowser();
    },
  };
}
