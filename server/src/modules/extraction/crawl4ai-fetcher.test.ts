import { describe, expect, it, vi } from 'vitest';
import { createCrawl4aiFetcher, type Crawl4aiEvent, type Crawl4aiFetcherOptions } from './crawl4ai-fetcher.js';
import { PageFetchError } from './extraction.processor.js';

const TOKEN = 'secret-token-that-is-32-characters-long';
const PAGE = 'https://careers.example.com/jobs/42';
const allow = () => Promise.resolve(null);

const LONG_TEXT = 'Readable page text that keeps the page from looking unfinished. '.repeat(10);
const longHtml = (label = 'Job'): string => `<h1>${label}</h1><p>${LONG_TEXT}</p>`;
const GOOD_HTML = longHtml();

const goodResult = {
  success: true,
  html: GOOD_HTML,
  status_code: 200,
  redirected_url: `${PAGE}?ref=1`,
  redirected_status_code: 200,
  error_message: '',
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

/** A fetcher whose container answers `crawl` (and a supported version) without any network. */
function rig(crawl: () => Response | Promise<Response>, overrides: Partial<Crawl4aiFetcherOptions> = {}, version = '0.9.6') {
  const events: Crawl4aiEvent[] = [];
  const request = vi.fn<typeof fetch>((url) =>
    Promise.resolve((url as string).endsWith('/health') ? json({ version }) : crawl()),
  );
  const fetcher = createCrawl4aiFetcher({
    baseUrl: 'http://127.0.0.1:11235/',
    token: TOKEN,
    request,
    dns: { resolveHost: () => Promise.resolve(['93.184.216.34']) },
    onEvent: (event) => events.push(event),
    ...overrides,
  });
  const crawls = () => request.mock.calls.filter(([url]) => (url as string).endsWith('/crawl'));
  return { fetcher, request, events, crawls };
}

async function failure(promise: Promise<unknown>): Promise<PageFetchError> {
  const error = await promise.then(() => null, (reason: unknown) => reason);
  if (!(error instanceof PageFetchError)) {
    throw new Error('expected a PageFetchError');
  }
  return error;
}

describe('a page the container can read', () => {
  it('returns its HTML, final URL and status', async () => {
    const { fetcher } = rig(() => json({ results: [goodResult] }));

    await expect(fetcher.fetch(PAGE, allow)).resolves.toEqual({ html: GOOD_HTML, finalUrl: `${PAGE}?ref=1`, status: 200 });
  });

  it('sends the token, one URL and the tuned crawler settings', async () => {
    const { fetcher, crawls } = rig(() => json({ results: [goodResult] }));

    await fetcher.fetch(PAGE, allow);

    const [url, init] = crawls()[0] ?? [];
    expect(url).toBe('http://127.0.0.1:11235/crawl');
    expect(init).toMatchObject({ method: 'POST', redirect: 'error', headers: { authorization: `Bearer ${TOKEN}` } });
    expect(JSON.parse(init?.body as string)).toEqual({
      urls: [PAGE],
      browser_config: { headless: true },
      crawler_config: {
        cache_mode: 'bypass',
        page_timeout: 40_000,
        delay_before_return_html: 3,
        remove_consent_popups: true,
        process_iframes: true,
        flatten_shadow_dom: true,
      },
    });
  });

  it('never sends stealth, identity, retry, proxy, cookie or header options', async () => {
    const { fetcher, crawls } = rig(() => json({ results: [goodResult] }));

    await fetcher.fetch(PAGE, allow);

    const body: unknown = JSON.parse(crawls()[0]?.[1]?.body as string);
    const keys: string[] = [];
    const collect = (value: unknown): void => {
      if (Array.isArray(value)) {
        value.forEach(collect);
      } else if (value !== null && typeof value === 'object') {
        for (const [key, nested] of Object.entries(value)) {
          keys.push(key);
          collect(nested);
        }
      }
    };
    collect(body);
    const forbidden = [
      'enable_stealth',
      'user_agent',
      'user_agent_mode',
      'magic',
      'simulate_user',
      'override_navigator',
      'max_retries',
      'proxy',
      'proxies',
      'cookies',
      'headers',
    ];
    for (const key of forbidden) {
      expect(keys, key).not.toContain(key);
    }
  });

  it.each([403, 404, 999])('passes HTTP %i of the page through for the processor to judge', async (status) => {
    const result = { ...goodResult, success: false, status_code: status, redirected_status_code: null, error_message: 'Blocked by anti-bot protection' };
    const { fetcher } = rig(() => json({ results: [result] }));

    await expect(fetcher.fetch(PAGE, allow)).resolves.toMatchObject({ status });
  });
});

describe('a page that needs a second look', () => {
  const structural =
    'Blocked by anti-bot protection: Structural: minimal_text, no_content_elements, script_heavy_shell (15610 bytes)';
  const structuralAnswer = () => json({ results: [{ ...goodResult, success: false, error_message: structural }] });

  it('asks once more after 8 seconds and reads the page', async () => {
    let calls = 0;
    const { fetcher, crawls } = rig(() => {
      calls += 1;
      return calls === 1 ? structuralAnswer() : json({ results: [goodResult] });
    });

    await expect(fetcher.fetch(PAGE, allow)).resolves.toMatchObject({ html: GOOD_HTML });
    expect(crawls()).toHaveLength(2);
    expect(JSON.parse(crawls()[0]?.[1]?.body as string)).toMatchObject({
      crawler_config: { delay_before_return_html: 3 },
    });
    expect(JSON.parse(crawls()[1]?.[1]?.body as string)).toMatchObject({
      crawler_config: { delay_before_return_html: 8 },
    });
  });

  it('fails as ACCESS_RESTRICTED when the second answer is still Structural:', async () => {
    const { fetcher, crawls } = rig(structuralAnswer);

    expect((await failure(fetcher.fetch(PAGE, allow))).code).toBe('ACCESS_RESTRICTED');
    expect(crawls()).toHaveLength(2);
  });

  it('does not ask again after a real refusal', async () => {
    const { fetcher, crawls } = rig(() =>
      json({ results: [{ ...goodResult, success: false, error_message: 'Blocked by anti-bot protection: challenge' }] }),
    );

    expect((await failure(fetcher.fetch(PAGE, allow))).code).toBe('ACCESS_RESTRICTED');
    expect(crawls()).toHaveLength(1);
  });

  it('shares one time limit between both looks', async () => {
    const signals: AbortSignal[] = [];
    const request: typeof fetch = (url, init) => {
      if ((url as string).endsWith('/health')) {
        return Promise.resolve(json({ version: '0.9.6' }));
      }
      signals.push(init?.signal as AbortSignal);
      if (signals.length === 1) {
        return Promise.resolve(structuralAnswer());
      }
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      });
    };
    const { fetcher } = rig(() => json({}), { request, timeoutMs: 30 });

    expect((await failure(fetcher.fetch(PAGE, allow))).code).toBe('PAGE_TIMEOUT');
    expect(signals).toHaveLength(2);
    expect(signals[1]).toBe(signals[0]);
    expect(signals[0]?.aborted).toBe(true);
  });
});

describe('a short page from a script-built site', () => {
  const shortHtml = '<h1>Loading</h1><p>Please wait.</p>';
  const shortResult = () => ({ ...goodResult, html: shortHtml });

  it('takes the second look after 8 seconds and keeps the longer second answer', async () => {
    let calls = 0;
    const secondHtml = longHtml('Loaded');
    const { fetcher, crawls } = rig(() => {
      calls += 1;
      return calls === 1
        ? json({ results: [shortResult()] })
        : json({ results: [{ ...goodResult, html: secondHtml, redirected_url: `${PAGE}?ref=2` }] });
    });

    await expect(fetcher.fetch(PAGE, allow)).resolves.toEqual({
      html: secondHtml,
      finalUrl: `${PAGE}?ref=2`,
      status: 200,
    });
    expect(crawls()).toHaveLength(2);
    expect(JSON.parse(crawls()[0]?.[1]?.body as string)).toMatchObject({
      crawler_config: { delay_before_return_html: 3 },
    });
    expect(JSON.parse(crawls()[1]?.[1]?.body as string)).toMatchObject({
      crawler_config: { delay_before_return_html: 8 },
    });
  });

  it.each<[string, () => Response]>([
    ['a shorter page', () => json({ results: [{ ...goodResult, html: '<p>Still loading.</p>' }] })],
    ['a page with the same text', () => json({ results: [shortResult()] })],
    ['a refused page', () => json({ results: [{ ...goodResult, success: false, error_message: 'Blocked by anti-bot protection: x' }] })],
    ['a page with an error status', () => json({ results: [{ ...goodResult, html: longHtml('Error'), status_code: 403, redirected_status_code: 403 }] })],
  ])('keeps the first answer when the second look gives %s', async (_name, second) => {
    let calls = 0;
    const { fetcher, crawls } = rig(() => {
      calls += 1;
      return calls === 1 ? json({ results: [shortResult()] }) : second();
    });

    await expect(fetcher.fetch(PAGE, allow)).resolves.toEqual({
      html: shortHtml,
      finalUrl: `${PAGE}?ref=1`,
      status: 200,
    });
    expect(crawls()).toHaveLength(2);
  });

  it('returns a page nested too deeply to measure, without a second look', async () => {
    const deep = `${'<div>'.repeat(20_000)}x`;
    const { fetcher, crawls } = rig(() => json({ results: [{ ...goodResult, html: deep }] }));

    await expect(fetcher.fetch(PAGE, allow)).resolves.toMatchObject({ html: deep, status: 200 });
    expect(crawls()).toHaveLength(1);
  }, 20_000);

  it('keeps the first answer when the second request fails', async () => {
    let calls = 0;
    const { fetcher, crawls } = rig(() => {
      calls += 1;
      return calls === 1 ? json({ results: [shortResult()] }) : Promise.reject(new TypeError('fetch failed'));
    });

    await expect(fetcher.fetch(PAGE, allow)).resolves.toEqual({
      html: shortHtml,
      finalUrl: `${PAGE}?ref=1`,
      status: 200,
    });
    expect(crawls()).toHaveLength(2);
  });

  it('keeps the first answer when the second request times out', async () => {
    const signals: AbortSignal[] = [];
    const request: typeof fetch = (url, init) => {
      if ((url as string).endsWith('/health')) {
        return Promise.resolve(json({ version: '0.9.6' }));
      }
      signals.push(init?.signal as AbortSignal);
      if (signals.length === 1) {
        return Promise.resolve(json({ results: [shortResult()] }));
      }
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      });
    };
    const { fetcher } = rig(() => json({}), { request, timeoutMs: 30 });

    await expect(fetcher.fetch(PAGE, allow)).resolves.toMatchObject({ html: shortHtml });
    expect(signals).toHaveLength(2);
    expect(signals[1]).toBe(signals[0]);
  });

  it.each([
    ['exactly 500 characters', `<p>${'a'.repeat(500)}</p>`],
    ['more than 500 characters', longHtml()],
  ])('asks once when the page has %s of readable text', async (_name, html) => {
    const { fetcher, crawls } = rig(() => json({ results: [{ ...goodResult, html }] }));

    await expect(fetcher.fetch(PAGE, allow)).resolves.toMatchObject({ html });
    expect(crawls()).toHaveLength(1);
  });

  it('asks once for a 404 page with little text', async () => {
    const result = { ...goodResult, status_code: 404, redirected_status_code: 404, html: '<h1>Not found</h1>' };
    const { fetcher, crawls } = rig(() => json({ results: [result] }));

    await expect(fetcher.fetch(PAGE, allow)).resolves.toMatchObject({ status: 404, html: '<h1>Not found</h1>' });
    expect(crawls()).toHaveLength(1);
  });
});

describe('pages never handed to the container', () => {
  it('stops when the URL is not authorized', async () => {
    const { fetcher, request } = rig(() => json({ results: [goodResult] }));

    expect((await failure(fetcher.fetch(PAGE, () => Promise.resolve('SITE_RESTRICTED')))).code).toBe('SITE_RESTRICTED');
    expect(request).not.toHaveBeenCalled();
  });

  it('stops when any address of the host is not public, or it does not resolve', async () => {
    const mixed = rig(() => json({}), { dns: { resolveHost: () => Promise.resolve(['93.184.216.34', '10.0.0.5']) } });
    const missing = rig(() => json({}), { dns: { resolveHost: () => Promise.reject(new Error('ENOTFOUND')) } });

    expect((await failure(mixed.fetcher.fetch(PAGE, allow))).code).toBe('URL_BLOCKED');
    expect((await failure(missing.fetcher.fetch(PAGE, allow))).code).toBe('NAVIGATION_FAILED');
    expect(mixed.request).not.toHaveBeenCalled();
    expect(missing.request).not.toHaveBeenCalled();
  });

  it.each(['0.8.9', '0.8.7', 'unknown'])('refuses Crawl4AI %s, which has no pinning proxy', async (version) => {
    const { fetcher, crawls, events } = rig(() => json({ results: [goodResult] }), {}, version);

    expect((await failure(fetcher.fetch(PAGE, allow))).code).toBe('WORKER_ERROR');
    expect(crawls()).toHaveLength(0);
    expect(events).toEqual(['unsupported_version']);
  });

  it.each(['0.9.0', '0.10.1', '1.0.0'])('accepts Crawl4AI %s and asks for the version once', async (version) => {
    const { fetcher, request } = rig(() => json({ results: [goodResult] }), {}, version);

    await fetcher.fetch(PAGE, allow);
    await fetcher.fetch(PAGE, allow);

    expect(request).toHaveBeenCalledTimes(3);
  });
});

describe('failures', () => {
  const unread = { ...goodResult, success: false, html: '', status_code: null, redirected_status_code: null };

  it.each([
    ['a wrong token', () => json({}, 401), 'WORKER_ERROR', ['unauthorized']],
    ['a container error', () => json({}, 500), 'NAVIGATION_FAILED', ['http_error']],
    ['an answer that is not JSON', () => new Response('<html>'), 'NAVIGATION_FAILED', ['bad_response']],
    ['an answer with no result', () => json({ results: [] }), 'NAVIGATION_FAILED', ['bad_response']],
    ['a page that did not load', () => json({ results: [{ ...unread, error_message: 'net::ERR_X' }] }), 'NAVIGATION_FAILED', []],
    ['a page that timed out', () => json({ results: [{ ...unread, error_message: 'Timeout 40000ms exceeded' }] }), 'PAGE_TIMEOUT', []],
    ['a bot wall served as 200', () => json({ results: [{ ...goodResult, success: false, error_message: 'Blocked by anti-bot protection: x' }] }), 'ACCESS_RESTRICTED', []],
  ])('maps %s', async (_name, answer, code, expectedEvents) => {
    const { fetcher, events } = rig(answer);

    const error = await failure(fetcher.fetch(PAGE, allow));

    expect(error).toMatchObject({ code, transient: false });
    expect(error.message).not.toContain(TOKEN);
    expect(events).toEqual(expectedEvents);
  });

  it('reports a container that is not running', async () => {
    const { fetcher, events } = rig(() => Promise.reject(new TypeError('fetch failed')));

    expect((await failure(fetcher.fetch(PAGE, allow))).code).toBe('NAVIGATION_FAILED');
    expect(events).toEqual(['unreachable']);
  });

  it('stops reading an answer that is too large', async () => {
    const { fetcher } = rig(() => json({ results: [{ ...goodResult, html: 'x'.repeat(5000) }] }), { maxResponseBytes: 1000 });

    expect((await failure(fetcher.fetch(PAGE, allow))).code).toBe('UNSUPPORTED_CONTENT');
  });

  it('gives up after its timeout', async () => {
    const request: typeof fetch = (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      });
    const { fetcher } = rig(() => json({}), { request, timeoutMs: 20 });

    expect((await failure(fetcher.fetch(PAGE, allow))).code).toBe('PAGE_TIMEOUT');
  });
});

it('sends one page at a time by default, and a failure does not block the next', async () => {
  let running = 0;
  let most = 0;
  let count = 0;
  const { fetcher } = rig(async () => {
    count += 1;
    running += 1;
    most = Math.max(most, running);
    const answer = count === 1 ? json({}, 500) : json({ results: [goodResult] });
    await new Promise((resolve) => setImmediate(resolve));
    running -= 1;
    return answer;
  });

  const outcomes = await Promise.allSettled([1, 2, 3].map(() => fetcher.fetch(PAGE, allow)));

  expect(outcomes.map((outcome) => outcome.status)).toEqual(['rejected', 'fulfilled', 'fulfilled']);
  expect(most).toBe(1);
});

it('runs up to the configured concurrency, the rest waiting in order', async () => {
  const urlOf = (input: string | URL | Request): string =>
    typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const started: string[] = [];
  let running = 0;
  let most = 0;
  const request = vi.fn<typeof fetch>(async (input, init) => {
    const url = urlOf(input);
    if (url.endsWith('/health')) {
      return json({ version: '0.9.6' });
    }
    const body = typeof init?.body === 'string' ? init.body : '{}';
    const target = (JSON.parse(body) as { urls: string[] }).urls[0] ?? '';
    started.push(target);
    running += 1;
    most = Math.max(most, running);
    await new Promise((resolve) => setTimeout(resolve, 10));
    running -= 1;
    return json({ results: [{ ...goodResult, redirected_url: target }] });
  });
  const { fetcher } = rig(() => json({}), { request, concurrency: 2 });
  const urls = [1, 2, 3, 4].map((n) => `${PAGE}?n=${n}`);

  const pages = await Promise.all(urls.map((url) => fetcher.fetch(url, allow)));

  expect(pages.map((page) => page.finalUrl)).toEqual(urls);
  expect(started).toEqual(urls);
  expect(most).toBe(2);
  expect(request.mock.calls.filter(([url]) => urlOf(url).endsWith('/health'))).toHaveLength(1);
});
