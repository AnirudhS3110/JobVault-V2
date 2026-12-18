import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createCrawl4aiFetcher } from './crawl4ai-fetcher.js';
import { extractFromLinkedIn } from './linkedin-extractor.js';

/*
 * Opt-in: needs a running Crawl4AI container and internet access. Give its address and token as
 * CRAWL4AI_TEST_URL and CRAWL4AI_TEST_TOKEN. CRAWL4AI_TEST_PAGES (optional, comma separated)
 * lists public LinkedIn job or post pages that should be readable.
 */
const baseUrl = process.env.CRAWL4AI_TEST_URL;
const token = process.env.CRAWL4AI_TEST_TOKEN;
const pages = (process.env.CRAWL4AI_TEST_PAGES ?? '').split(',').filter(Boolean);
const allow = () => Promise.resolve(null);

if (!baseUrl || !token) {
  console.warn('Crawl4AI integration tests skipped: set CRAWL4AI_TEST_URL and CRAWL4AI_TEST_TOKEN');
}

describe.skipIf(!baseUrl || !token)('a real Crawl4AI container', () => {
  const fetcher = createCrawl4aiFetcher({ baseUrl: baseUrl ?? '', token: token ?? '' });
  let hits = 0;
  let server: http.Server;
  let port: number;

  beforeAll(async () => {
    server = http.createServer((_request, response) => {
      hits += 1;
      response.end('internal');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(() => new Promise<void>((resolve) => {
    server.closeAllConnections();
    server.close(() => resolve());
  }));

  it('reads a public page', async () => {
    const page = await fetcher.fetch('https://example.com/', allow);

    expect(page).toMatchObject({ status: 200, finalUrl: 'https://example.com/' });
    expect(page.html).toContain('Example Domain');
  });

  it('reports a wrong token as WORKER_ERROR', async () => {
    const wrong = createCrawl4aiFetcher({ baseUrl: baseUrl ?? '', token: 'wrong' });

    await expect(wrong.fetch('https://example.com/', allow)).rejects.toMatchObject({ code: 'WORKER_ERROR' });
  });

  it('never lets a page reach this machine, even from inside the browser', async () => {
    // The container can reach this server by name, so only its own proxy stops the page.
    const target = `http://host.docker.internal:${port}/`;
    const html = `<h1>x</h1><img src="${target}img"><iframe src="${target}frame"></iframe><script>fetch("${target}js",{mode:"no-cors"})</script>`;
    const response = await fetch(`${baseUrl}/crawl`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        urls: [`raw:${html}`],
        crawler_config: { cache_mode: 'bypass', wait_until: 'load', delay_before_return_html: 2, process_iframes: true, capture_network_requests: true },
      }),
    });
    const body = await response.text();

    expect(response.status).toBe(200);
    // Proof that the browser really tried.
    expect(body).toContain(`${target}img`);
    expect(body).toMatch(/request_failed|"status":\s*403/);
    expect(hits).toBe(0);
  });

  it.each(pages)('reads the job or post on %s', async (url) => {
    const page = await fetcher.fetch(url, allow);

    expect(page.status).toBe(200);
    expect(extractFromLinkedIn(page.html)?.data.description).toBeTruthy();
  });
});
