import { describe, expect, it, vi } from 'vitest';
import { PageFetchError } from './extraction.processor.js';
import {
  allowsLinkedInHosts,
  chromeUserAgent,
  createChromeReader,
  parseRetryAfterMs,
  resolveChromeWaits,
  waitForSteadyText,
  type TextProbe,
} from './chrome-reader.js';

describe('chromeUserAgent', () => {
  it.each([
    ['win32', 'Windows NT 10.0; Win64; x64'],
    ['linux', 'X11; Linux x86_64'],
    ['darwin', 'Macintosh; Intel Mac OS X 10_15_7'],
  ] as const)('uses the real major version and the %s platform', (platform, description) => {
    expect(chromeUserAgent('160.0.7000.1', platform)).toBe(
      `Mozilla/5.0 (${description}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/160.0.0.0 Safari/537.36`,
    );
  });

  it('never says Headless or JobVault', () => {
    const userAgent = chromeUserAgent('160.0.7000.1', 'linux');

    expect(userAgent).not.toMatch(/Headless/i);
    expect(userAgent).not.toMatch(/JobVault/i);
  });
});

describe('parseRetryAfterMs', () => {
  it.each([
    ['1', 1000],
    ['10', 10000],
    [' 5 ', 5000],
    ['0', 6000],
    ['11', 6000],
    ['3600', 6000],
    ['1.5', 6000],
    ['abc', 6000],
    ['', 6000],
    [null, 6000],
    [undefined, 6000],
  ])('reads %j as %i ms', (header, expected) => {
    expect(parseRetryAfterMs(header, 6000)).toBe(expected);
  });

  it('uses the given default for a missing or out-of-range value', () => {
    expect(parseRetryAfterMs('3600', 120)).toBe(120);
    expect(parseRetryAfterMs(null, 120)).toBe(120);
    expect(parseRetryAfterMs('2', 120)).toBe(2000);
  });
});

describe('allowsLinkedInHosts', () => {
  it('is on only for a LinkedIn task whose asked-for address is a LinkedIn job or post', () => {
    expect(allowsLinkedInHosts(true, 'https://www.linkedin.com/jobs/view/1')).toBe(true);
    expect(allowsLinkedInHosts(true, 'https://in.linkedin.com/jobs/view/1')).toBe(true);
    expect(allowsLinkedInHosts(true, 'https://www.linkedin.com/posts/acme_hiring-1')).toBe(true);
  });

  it('is off for another LinkedIn page, lnkd.in, another site, when LinkedIn is off, or a bad URL', () => {
    expect(allowsLinkedInHosts(true, 'https://www.linkedin.com/authwall?x=1')).toBe(false);
    expect(allowsLinkedInHosts(true, 'https://www.linkedin.com/in/jane')).toBe(false);
    expect(allowsLinkedInHosts(true, 'https://lnkd.in/abc')).toBe(false);
    expect(allowsLinkedInHosts(true, 'https://example.com/jobs/1')).toBe(false);
    expect(allowsLinkedInHosts(false, 'https://www.linkedin.com/jobs/view/1')).toBe(false);
    expect(allowsLinkedInHosts(undefined, 'https://www.linkedin.com/jobs/view/1')).toBe(false);
    expect(allowsLinkedInHosts(true, 'not a url')).toBe(false);
  });
});

describe('waitForSteadyText', () => {
  const waits = resolveChromeWaits();

  it('waits for steady text of at least 500 characters, no earlier than 1500 ms', async () => {
    let now = 0;
    const probe: TextProbe = {
      readLength: () => Promise.resolve(600),
      sleep: (ms) => {
        now += ms;
        return Promise.resolve();
      },
      now: () => now,
    };

    expect(await waitForSteadyText(probe, waits)).toBe(600);
    expect(now).toBeGreaterThanOrEqual(1500);
    expect(now).toBeLessThan(2000);
  });

  it('starts the steady count again when the text changes', async () => {
    let now = 0;
    const probe: TextProbe = {
      readLength: () => Promise.resolve(now < 1000 ? 600 : 650),
      sleep: (ms) => {
        now += ms;
        return Promise.resolve();
      },
      now: () => now,
    };

    expect(await waitForSteadyText(probe, waits)).toBe(650);
    expect(now).toBeGreaterThanOrEqual(2000);
    expect(now).toBeLessThan(2300);
  });

  it('never waits past latestMs and returns the last length under the minimum', async () => {
    let now = 0;
    const probe: TextProbe = {
      readLength: () => Promise.resolve(100),
      sleep: (ms) => {
        now += ms;
        return Promise.resolve();
      },
      now: () => now,
    };

    expect(await waitForSteadyText(probe, waits)).toBe(100);
    expect(now).toBeLessThanOrEqual(11000);
    expect(now).toBeGreaterThanOrEqual(10999);
  });

  it('counts a failed read as 0 characters', async () => {
    let now = 0;
    const probe: TextProbe = {
      readLength: () => Promise.reject(new Error('frame went away')),
      sleep: (ms) => {
        now += ms;
        return Promise.resolve();
      },
      now: () => now,
    };

    const shortWaits = resolveChromeWaits({ latestMs: 300, earliestMs: 50, steadyMs: 50, minTextChars: 10 });
    expect(await waitForSteadyText(probe, shortWaits)).toBe(0);
    expect(now).toBeLessThanOrEqual(300);
  });

  it('lets tests shorten the waits', () => {
    expect(resolveChromeWaits({ minTextChars: 20, retryAfterMs: 30 })).toMatchObject({
      minTextChars: 20,
      steadyMs: 1000,
      earliestMs: 1500,
      latestMs: 11000,
      retryAfterMs: 30,
    });
    expect(resolveChromeWaits()).toEqual({
      minTextChars: 500,
      steadyMs: 1000,
      earliestMs: 1500,
      latestMs: 11000,
      retryAfterMs: 6000,
    });
  });
});

describe('createChromeReader: authorize first', () => {
  it('calls authorize once for the asked-for address before opening anything and throws its code', async () => {
    const host = { newContext: vi.fn(), version: vi.fn(), close: vi.fn() };
    const authorize = vi.fn(() => Promise.resolve('SITE_RESTRICTED' as const));
    const reader = createChromeReader({ host });

    const error = await reader.fetch('https://example.com/jobs/1', authorize).then(
      () => null,
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(PageFetchError);
    expect((error as PageFetchError).code).toBe('SITE_RESTRICTED');
    expect(authorize).toHaveBeenCalledExactlyOnceWith('https://example.com/jobs/1');
    expect(host.newContext).not.toHaveBeenCalled();
    expect(host.version).not.toHaveBeenCalled();
  });
});
