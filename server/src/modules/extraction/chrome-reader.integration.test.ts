import { createSocket } from 'node:dgram';
import { existsSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { chromium } from 'playwright';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createBrowserHost, type BrowserHost } from './browser-host.js';
import { createChromeReader, type ChromeReaderOptions } from './chrome-reader.js';
import type { ExtractionErrorCode } from './extraction.model.js';
import { PageFetchError, type FetchedPage } from './extraction.processor.js';
import { checkUrl } from './url-guard.js';

// Real Chromium against a local server; no external site is contacted. The fixture lives on
// loopback, which production policy refuses, so these tests widen only the address policy and
// the port list.
const available = existsSync(chromium.executablePath());
const HOST = 'jobs.fixture.test';

interface Hit {
  url: string;
  headers: IncomingMessage['headers'];
}

interface LocalServer {
  port: number;
  hits: Hit[];
  close(): Promise<void>;
}

async function startServer(handler: (req: IncomingMessage, res: ServerResponse) => void): Promise<LocalServer> {
  const hits: Hit[] = [];
  const server = createServer((req, res) => {
    hits.push({ url: req.url ?? '', headers: req.headers });
    handler(req, res);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    port: (server.address() as AddressInfo).port,
    hits,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

const page = (body: string): string =>
  `<!doctype html><html><head><title>T</title></head><body>${body}</body></html>`;

describe.skipIf(!available)('Chrome reader against a local fixture', () => {
  let fixture: LocalServer;
  let other: LocalServer;
  let host: BrowserHost;
  let udp: ReturnType<typeof createSocket>;
  let udpPort: number;
  const udpMessages: Buffer[] = [];
  const counters: Record<string, number> = {};

  const base = (): string => `http://${HOST}:${fixture.port}`;
  const loopbackDns = {
    resolveHost: (hostname: string) => Promise.resolve(hostname === HOST ? ['127.0.0.1'] : []),
    isAddressAllowed: (address: string) => address === '127.0.0.1',
  };
  const authorize = (url: string): Promise<ExtractionErrorCode | null> => {
    const check = checkUrl(url, { allowedPorts: new Set([String(fixture.port)]) });
    if (check.ok) {
      return Promise.resolve(null);
    }
    return Promise.resolve(check.reason === 'SITE_RESTRICTED' ? 'SITE_RESTRICTED' : 'URL_BLOCKED');
  };
  const makeReader = (overrides: Partial<ChromeReaderOptions> = {}): ReturnType<typeof createChromeReader> =>
    createChromeReader({
      host,
      navigationTimeoutMs: 10_000,
      taskTimeoutMs: 15_000,
      proxy: {
        allowedPorts: new Set([String(fixture.port)]),
        dns: loopbackDns,
      },
      waits: { minTextChars: 10, steadyMs: 50, earliestMs: 20, latestMs: 1000, retryAfterMs: 60 },
      ...overrides,
    });
  const outcome = (
    reader: ReturnType<typeof createChromeReader>,
    url: string,
  ): Promise<{ page: FetchedPage } | { error: unknown }> =>
    reader.fetch(url, authorize).then(
      (fetched) => ({ page: fetched }),
      (error: unknown) => ({ error }),
    );
  const hitCount = (path: string): number => fixture.hits.filter((hit) => hit.url === path).length;

  beforeAll(async () => {
    udp = createSocket('udp4');
    udp.on('message', (message) => udpMessages.push(message));
    await new Promise<void>((resolve) => udp.bind(0, '127.0.0.1', resolve));
    udpPort = udp.address().port;

    other = await startServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('SECRET-FROM-OTHER-SERVER');
    });

    fixture = await startServer((req, res) => {
      const path = (req.url ?? '').split('?')[0] ?? '';
      const sendHtml = (body: string, status = 200, headers: Record<string, string> = {}): void => {
        res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', ...headers });
        res.end(page(body));
      };
      const redirect = (to: string): void => {
        res.writeHead(302, { location: to });
        res.end();
      };
      const count = (): number => {
        counters[path] = (counters[path] ?? 0) + 1;
        return counters[path];
      };
      switch (path) {
        case '/ua':
          return sendHtml('<p>User agent page with enough text.</p>');
        case '/ok':
          return sendHtml('<h1>OK page</h1><p>This page opens normally.</p>');
        case '/moves-on':
          return sendHtml(`<p>Wait</p><script>setTimeout(function () { location.replace('/ok'); }, 200);</script>`);
        case '/delayed': {
          const longText = 'Backend engineer role with payment systems and APIs. '.repeat(14);
          return sendHtml(
            `<p id="app">Loading</p><script>setTimeout(function () { document.getElementById('app').textContent = ${JSON.stringify(longText)}; }, 2000);</script>`,
          );
        }
        case '/frame-page':
          return sendHtml('<p>Short main page</p><iframe src="/frame"></iframe>');
        case '/frame':
          return sendHtml(`<h1>Role inside the frame</h1><p>${'Frame job description text. '.repeat(20)}</p>`);
        case '/redirect-other':
          return redirect(`http://127.0.0.1:${other.port}/secret`);
        case '/redirect-metadata':
          return redirect('http://169.254.169.254/latest/meta-data/');
        case '/script-fetch':
          return sendHtml(
            `<p>Script fetch page</p><script>
              fetch('http://127.0.0.1:${other.port}/steal').then(function (r) { return r.text(); }).then(function (t) {
                document.body.insertAdjacentHTML('beforeend', '<div id="stolen">' + t + '</div>');
              }).catch(function () {});
              fetch('http://169.254.169.254/latest/meta-data/').catch(function () {});
              setTimeout(function () { document.body.insertAdjacentHTML('beforeend', '<p>${'Extra page text to settle. '.repeat(4)}</p>'); }, 50);
            </script>`,
          );
        case '/webrtc':
          return sendHtml(
            `<p id="rtc"></p><script>
              document.getElementById('rtc').textContent = 'rtc=' + typeof RTCPeerConnection;
              try {
                var pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:127.0.0.1:${udpPort}' }] });
                pc.createDataChannel('x');
                pc.createOffer().then(function (o) { return pc.setLocalDescription(o); }).catch(function () {});
              } catch (e) {}
              document.body.insertAdjacentHTML('beforeend', '<p>${'WebRTC page text. '.repeat(4)}</p>');
            </script>`,
          );
        case '/image':
          return sendHtml(`<p>${'Image page text. '.repeat(5)}</p><img src="/image.png">`);
        case '/image.png':
          res.writeHead(200, { 'content-type': 'image/png' });
          return void res.end();
        case '/retry-then-ok':
          if (count() === 1) {
            res.writeHead(429, { 'content-type': 'text/html' });
            return void res.end(page('<p>Too many requests</p>'));
          }
          return sendHtml('<h1>After retry</h1><p>The retry succeeded.</p>');
        case '/always-429':
          count();
          res.writeHead(429, { 'content-type': 'text/html' });
          return void res.end(page('<p>Too many requests</p>'));
        case '/retry-then-403':
          if (count() === 1) {
            res.writeHead(429, { 'content-type': 'text/html' });
            return void res.end(page('<p>Too many requests</p>'));
          }
          return sendHtml('<p>Forbidden after retry</p>', 403);
        case '/forbidden':
          count();
          return sendHtml('<p>Forbidden</p>', 403);
        case '/retry-3600':
          if (count() === 1) {
            res.writeHead(429, { 'content-type': 'text/html', 'retry-after': '3600' });
            return void res.end(page('<p>Too many requests</p>'));
          }
          return sendHtml('<h1>After the short default wait</h1>');
        case '/slow':
          return void setTimeout(() => {
            if (!res.destroyed) {
              sendHtml('<h1>Late page</h1>');
            }
          }, 3000);
        case '/cookie-set':
          return sendHtml(
            `<p>${'Cookie set page text. '.repeat(4)}</p><script>document.cookie = 'client=first; path=/';</script>`,
            200,
            { 'set-cookie': 'server=first; Path=/' },
          );
        case '/cookie-echo':
          return void setTimeout(() => {
            sendHtml(
              `<div id="out"></div><script>document.getElementById('out').textContent = 'cookie=' + (document.cookie || 'none');</script><p>${'Echo page text. '.repeat(4)}</p>`,
            );
          }, 250);
        default:
          res.writeHead(404, { 'content-type': 'text/html' });
          return void res.end(page('<p>Not found</p>'));
      }
    });
    host = createBrowserHost();
  });

  beforeEach(() => {
    fixture.hits.length = 0;
    other.hits.length = 0;
    udpMessages.length = 0;
    for (const key of Object.keys(counters)) {
      delete counters[key];
    }
  });

  afterAll(async () => {
    await host?.close();
    await fixture?.close();
    await other?.close();
    await new Promise<void>((resolve) => udp?.close(() => resolve()));
  });

  it('reports the address the page moved to by script, not the one it started with', async () => {
    const fetched = await makeReader().fetch(`${base()}/moves-on`, authorize);

    expect(fetched.finalUrl).toBe(`${base()}/ok`);
    expect(fetched.html).toContain('This page opens normally.');
  });

  it('identifies as ordinary Chrome, with the real major version and platform, and no Headless or JobVault hint', async () => {
    const reader = makeReader();

    const fetched = await reader.fetch(`${base()}/ua`, authorize);
    const hit = fixture.hits.find((entry) => entry.url === '/ua');
    const userAgent = hit?.headers['user-agent'] ?? '';
    const clientHints = hit?.headers['sec-ch-ua'];
    const hints = Array.isArray(clientHints) ? clientHints.join(',') : (clientHints ?? '');
    const major = (await host.version()).split('.')[0];
    const platform =
      process.platform === 'win32'
        ? 'Windows NT 10.0; Win64; x64'
        : process.platform === 'darwin'
          ? 'Macintosh; Intel Mac OS X 10_15_7'
          : 'X11; Linux x86_64';

    expect(fetched.html).toContain('User agent page');
    expect(userAgent).toContain(platform);
    expect(userAgent).toContain(`Chrome/${major}.0.0.0 Safari/537.36`);
    expect(userAgent).not.toMatch(/Headless/i);
    expect(userAgent).not.toMatch(/JobVault/i);
    expect(hints).not.toMatch(/Headless/i);
    expect(hints).not.toMatch(/JobVault/i);
  });

  it('waits for text written by a script after 2 seconds', async () => {
    const reader = makeReader({ waits: { minTextChars: 500, steadyMs: 1000, earliestMs: 1500, latestMs: 7000 } });

    const fetched = await reader.fetch(`${base()}/delayed`, authorize);

    expect(fetched.html).toContain('Backend engineer role with payment systems');
  });

  it('adds the text of a job inside an iframe when the main page is short', async () => {
    const reader = makeReader({ waits: { minTextChars: 500, steadyMs: 100, earliestMs: 100, latestMs: 1500 } });

    const fetched = await reader.fetch(`${base()}/frame-page`, authorize);

    expect(fetched.html).toContain('<section>');
    expect(fetched.html).toContain('Role inside the frame');
    expect(fetched.html).toMatch(/<section>[\s\S]*<\/section>[\s\S]*<\/body>/);
  });

  it.each([
    ['another loopback port', '/redirect-other'],
    ['the metadata address', '/redirect-metadata'],
  ])('never arrives at a redirect to %s', async (_label, path) => {
    const reader = makeReader();

    const result = await outcome(reader, `${base()}${path}`);

    expect(other.hits).toEqual([]);
    if ('page' in result) {
      expect(result.page.finalUrl).not.toContain('169.254.169.254');
      expect(result.page.status).not.toBe(200);
    }
  });

  it('gives a page script nothing when it fetches a loopback or metadata address', async () => {
    const reader = makeReader({ waits: { minTextChars: 10, steadyMs: 50, earliestMs: 20, latestMs: 900 } });

    const fetched = await reader.fetch(`${base()}/script-fetch`, authorize);
    await new Promise((resolve) => setTimeout(resolve, 200));

    expect(other.hits).toEqual([]);
    expect(fetched.html).not.toContain('SECRET-FROM-OTHER-SERVER');
  });

  it('sends no UDP packet when a page opens WebRTC to a local STUN server', async () => {
    const reader = makeReader({ waits: { minTextChars: 10, steadyMs: 50, earliestMs: 20, latestMs: 900 } });

    const fetched = await reader.fetch(`${base()}/webrtc`, authorize);
    await new Promise((resolve) => setTimeout(resolve, 300));

    expect(fetched.html).toContain('rtc=function');
    expect(udpMessages).toEqual([]);
  });

  it('never requests an image', async () => {
    const reader = makeReader();

    const fetched = await reader.fetch(`${base()}/image`, authorize);

    expect(fetched.html).toContain('Image page text');
    expect(hitCount('/image.png')).toBe(0);
  });

  it('gives the page after one retry when a 429 is followed by 200', async () => {
    const reader = makeReader();

    const started = Date.now();
    const fetched = await reader.fetch(`${base()}/retry-then-ok`, authorize);

    expect(fetched.status).toBe(200);
    expect(fetched.html).toContain('After retry');
    expect(hitCount('/retry-then-ok')).toBe(2);
    expect(Date.now() - started).toBeGreaterThanOrEqual(50);
  });

  it('gives 429 after exactly two requests when both answers are 429', async () => {
    const reader = makeReader();

    const fetched = await reader.fetch(`${base()}/always-429`, authorize);

    expect(fetched.status).toBe(429);
    expect(hitCount('/always-429')).toBe(2);
  });

  it('returns the second answer whatever it is after a 429', async () => {
    const reader = makeReader();

    const fetched = await reader.fetch(`${base()}/retry-then-403`, authorize);

    expect(fetched.status).toBe(403);
    expect(hitCount('/retry-then-403')).toBe(2);
  });

  it('returns the first 429 answer when too little task time is left for a retry', async () => {
    const reader = makeReader({
      navigationTimeoutMs: 5000,
      taskTimeoutMs: 1500,
      waits: { minTextChars: 10, steadyMs: 50, earliestMs: 20, latestMs: 1000, retryAfterMs: 60 },
    });

    const fetched = await reader.fetch(`${base()}/always-429`, authorize);

    expect(fetched.status).toBe(429);
    expect(hitCount('/always-429')).toBe(1);
  });

  it('asks only once for a 403', async () => {
    const reader = makeReader();

    const fetched = await reader.fetch(`${base()}/forbidden`, authorize);

    expect(fetched.status).toBe(403);
    expect(hitCount('/forbidden')).toBe(1);
  });

  it('waits the short default when Retry-After is 3600', async () => {
    const reader = makeReader({
      waits: { minTextChars: 10, steadyMs: 50, earliestMs: 20, latestMs: 1000, retryAfterMs: 80 },
    });

    const started = Date.now();
    const fetched = await reader.fetch(`${base()}/retry-3600`, authorize);
    const elapsed = Date.now() - started;

    expect(fetched.status).toBe(200);
    expect(fetched.html).toContain('After the short default wait');
    expect(hitCount('/retry-3600')).toBe(2);
    expect(elapsed).toBeGreaterThanOrEqual(70);
    expect(elapsed).toBeLessThan(2500);
  });

  it('reports a slow page as PAGE_TIMEOUT, closes everything, and keeps working', async () => {
    const reader = makeReader({ navigationTimeoutMs: 500, taskTimeoutMs: 5000 });

    const error = await outcome(reader, `${base()}/slow`);

    expect(error).toHaveProperty('error');
    expect((error as { error: unknown }).error).toBeInstanceOf(PageFetchError);
    expect(((error as { error: PageFetchError }).error).code).toBe('PAGE_TIMEOUT');
    expect((await reader.fetch(`${base()}/ok`, authorize)).html).toContain('OK page');
  });

  it('keeps cookies of two pages opened at the same time apart', async () => {
    const reader = makeReader();

    const [first, second] = await Promise.all([
      reader.fetch(`${base()}/cookie-set`, authorize),
      reader.fetch(`${base()}/cookie-echo`, authorize),
    ]);

    expect(first.html).toContain('Cookie set page');
    expect(second.html).toContain('cookie=none');
    expect(second.html).not.toContain('first');
  });
});

describe.skipIf(available)('Chrome reader (skipped)', () => {
  it.skip('Chromium is not installed; run "npx playwright install chromium"', () => undefined);
});
