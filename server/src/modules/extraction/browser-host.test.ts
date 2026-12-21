import { EventEmitter } from 'node:events';
import type { BrowserContextOptions } from 'playwright';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PageFetchError } from './extraction.processor.js';

const launch = vi.fn();

vi.mock('playwright', () => ({
  chromium: { launch: (...args: unknown[]): unknown => launch(...args) as unknown },
  errors: { TimeoutError: class TimeoutError extends Error {} },
}));

const { createBrowserHost, classifyBrowserError } = await import('./browser-host.js');

class FakeContext extends EventEmitter {
  close(): Promise<void> {
    this.emit('close');
    return Promise.resolve();
  }
}

class FakeBrowser extends EventEmitter {
  readonly contexts: FakeContext[] = [];
  readonly contextOptions: BrowserContextOptions[] = [];
  closed = 0;
  connected = true;

  constructor(readonly versionString = '160.0.7000.1') {
    super();
  }

  isConnected(): boolean {
    return this.connected;
  }

  version(): string {
    return this.versionString;
  }

  newContext(options: BrowserContextOptions): Promise<FakeContext> {
    this.contextOptions.push(options);
    const context = new FakeContext();
    this.contexts.push(context);
    return Promise.resolve(context);
  }

  close(): Promise<void> {
    this.closed += 1;
    this.connected = false;
    this.emit('disconnected');
    return Promise.resolve();
  }

  crash(): void {
    this.connected = false;
    this.emit('disconnected');
  }
}

const EXPECTED_LAUNCH_OPTIONS = {
  channel: 'chromium',
  proxy: { server: 'per-context' },
  args: ['--blink-settings=imagesEnabled=false', '--webrtc-ip-handling-policy=disable_non_proxied_udp'],
};

beforeEach(() => {
  launch.mockReset();
  launch.mockImplementation(() => Promise.resolve(new FakeBrowser()));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('browser host', () => {
  it('starts full Chromium with the two flags on the first context and reuses it', async () => {
    const host = createBrowserHost();

    const first = (await host.newContext({ userAgent: 'a' })) as unknown as FakeContext;
    const second = (await host.newContext({ userAgent: 'b' })) as unknown as FakeContext;
    const browser = (await launch.mock.results[0]?.value) as FakeBrowser;

    expect(launch).toHaveBeenCalledTimes(1);
    expect(launch).toHaveBeenCalledWith(EXPECTED_LAUNCH_OPTIONS);
    expect(browser.contextOptions).toHaveLength(2);
    expect(first).not.toBe(second);
    await host.close();
  });

  it('starts the browser once when two callers ask at the same time', async () => {
    let resolveLaunch: (browser: FakeBrowser) => void = () => undefined;
    const pending = new Promise<FakeBrowser>((resolve) => {
      resolveLaunch = resolve;
    });
    const browser = new FakeBrowser();
    launch.mockImplementation(() => pending);
    const host = createBrowserHost();

    const both = Promise.all([host.newContext({}), host.newContext({})]);
    resolveLaunch(browser);
    await both;

    expect(launch).toHaveBeenCalledTimes(1);
    expect(browser.contexts).toHaveLength(2);
    await host.close();
  });

  it('starts again after the browser crashes', async () => {
    const first = new FakeBrowser();
    const second = new FakeBrowser();
    launch.mockImplementationOnce(() => Promise.resolve(first)).mockImplementationOnce(() => Promise.resolve(second));
    const host = createBrowserHost();

    await host.newContext({});
    first.crash();
    await host.newContext({});

    expect(launch).toHaveBeenCalledTimes(2);
    expect(second.contexts).toHaveLength(1);
    await host.close();
  });

  it('reports the real browser version and starts the browser for it', async () => {
    const host = createBrowserHost();

    expect(await host.version()).toBe('160.0.7000.1');
    expect(launch).toHaveBeenCalledTimes(1);
    await host.close();
  });

  it('closes the browser idleCloseMs after the last context was closed', async () => {
    vi.useFakeTimers();
    const browser = new FakeBrowser();
    launch.mockImplementation(() => Promise.resolve(browser));
    const host = createBrowserHost({ idleCloseMs: 1000 });

    const a = (await host.newContext({})) as unknown as FakeContext;
    const b = (await host.newContext({})) as unknown as FakeContext;
    await a.close();
    await vi.advanceTimersByTimeAsync(2000);
    expect(browser.closed).toBe(0);

    await b.close();
    await vi.advanceTimersByTimeAsync(999);
    expect(browser.closed).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(browser.closed).toBe(1);

    await host.newContext({});
    expect(launch).toHaveBeenCalledTimes(2);
    await host.close();
  });

  it('uses a timer that does not keep the process alive', async () => {
    const host = createBrowserHost({ idleCloseMs: 60_000 });
    const context = (await host.newContext({})) as unknown as FakeContext;
    const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout');

    await context.close();

    const handles = setTimeoutSpy.mock.results.map((result) => result.value as NodeJS.Timeout | number);
    expect(handles.some((handle) => typeof handle === 'object' && typeof handle.hasRef === 'function' && !handle.hasRef())).toBe(true);
    await host.close();
  });

  it('closes idle after a crash even when the crashed context never reported closing', async () => {
    vi.useFakeTimers();
    const first = new FakeBrowser();
    const second = new FakeBrowser();
    launch.mockImplementationOnce(() => Promise.resolve(first)).mockImplementationOnce(() => Promise.resolve(second));
    const host = createBrowserHost({ idleCloseMs: 1000 });

    await host.newContext({});
    first.crash();
    const context = (await host.newContext({})) as unknown as FakeContext;
    await context.close();
    await vi.advanceTimersByTimeAsync(1000);

    expect(second.closed).toBe(1);
    await host.close();
  });

  it('closes the browser and clears the idle timer on close', async () => {
    vi.useFakeTimers();
    const browser = new FakeBrowser();
    launch.mockImplementation(() => Promise.resolve(browser));
    const host = createBrowserHost({ idleCloseMs: 1000 });
    const context = (await host.newContext({})) as unknown as FakeContext;
    await context.close();

    await host.close();
    await vi.advanceTimersByTimeAsync(2000);

    expect(browser.closed).toBe(1);
    await host.close();
    expect(browser.closed).toBe(1);
  });
});

describe('classifyBrowserError', () => {
  it('maps a timeout to PAGE_TIMEOUT', async () => {
    const { errors } = await import('playwright');
    expect(classifyBrowserError(new errors.TimeoutError('Timeout'))).toMatchObject({ code: 'PAGE_TIMEOUT', transient: false });
  });

  it('maps a download to UNSUPPORTED_CONTENT', () => {
    expect(classifyBrowserError(new Error('net::ERR_ABORTED; download is starting'))).toMatchObject({
      code: 'UNSUPPORTED_CONTENT',
      transient: false,
    });
  });

  it('maps a network error to NAVIGATION_FAILED', () => {
    expect(classifyBrowserError(new Error('net::ERR_CONNECTION_REFUSED'))).toMatchObject({
      code: 'NAVIGATION_FAILED',
      transient: false,
    });
  });

  it('marks a crashed or closed browser as transient NAVIGATION_FAILED', () => {
    const error = classifyBrowserError(new Error('Target page, context or browser has been closed'));
    expect(error).toBeInstanceOf(PageFetchError);
    expect(error).toMatchObject({ code: 'NAVIGATION_FAILED', transient: true });
  });

  it('returns null for anything else', () => {
    expect(classifyBrowserError(new Error('something else'))).toBeNull();
    expect(classifyBrowserError('text')).toBeNull();
  });
});
