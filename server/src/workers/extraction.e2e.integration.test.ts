import 'dotenv/config';
import { existsSync } from 'node:fs';
import { Queue } from 'bullmq';
import { chromium } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { createAiResolver } from '../modules/ai-keys/ai-key.resolver.js';
import { createGeminiExtractor } from '../modules/extraction/gemini.client.js';
import { ExtractionTask } from '../modules/extraction/extraction.model.js';
import { createExtractionProducer, type ExtractionProducer } from '../modules/extraction/extraction.queue.js';
import { createPlaywrightFetcher, type ClosablePageFetcher } from '../modules/extraction/page-fetcher.js';
import { createRedisClient, parseRedisUrl } from '../modules/extraction/redis-connection.js';
import { createRobotsChecker } from '../modules/extraction/robots.service.js';
import { User } from '../modules/auth/user.model.js';
import { Job } from '../modules/jobs/job.model.js';
import { saveTestKeyFor, TEST_ENCRYPTION_SECRET } from '../test/ai-key.js';
import { loginAgent, registerFakeGoogleStrategy } from '../test/auth.js';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from '../test/database.js';
import { startFixtureServer, type FixtureServer } from '../test/fixture-server.js';
import { isReachable } from '../test/service-available.js';
import { startExtractionWorker, type ExtractionWorkerHandle } from './extraction.runtime.js';

// Whole pipeline, no mocks except the network target and the Gemini answer: API -> BullMQ on real
// Redis -> worker -> real Chromium -> local fixture site -> MongoDB -> confirm. Needs Redis and
// Chromium; skipped, with the reason, when either is missing. The queue name is unique so a running
// dev worker or leftover jobs cannot interfere.
const redisUrl = process.env.REDIS_URL ?? 'redis://localhost:6379';
const redis = parseRedisUrl(redisUrl);
const redisUp = await isReachable(redis.host, redis.port);
const chromiumInstalled = existsSync(chromium.executablePath());
const ready = redisUp && chromiumInstalled;

const HOST = 'jobs.fixture.test';
const queueName = `extraction-e2e-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;

const posting = JSON.stringify({
  '@context': 'https://schema.org',
  '@type': 'JobPosting',
  title: 'Platform Engineer',
  description: '<p>Run our platform.</p>',
  hiringOrganization: { name: 'Fixture Co' },
  jobLocation: { address: { addressLocality: 'Pune', addressCountry: 'IN' } },
});

/** What the scripted Gemini answers: it adds the experience to what the site states. */
const geminiAnswer = JSON.stringify({ pageKind: 'ONE_JOB', experience: '3+ years' });

describe.skipIf(!ready)('extraction end to end', () => {
  let fixture: FixtureServer;
  let producer: ExtractionProducer;
  let handle: ExtractionWorkerHandle;
  let fetcher: ClosablePageFetcher;
  let app: ReturnType<typeof createApp>;
  let agent: Awaited<ReturnType<typeof loginAgent>>;
  const cleanup = createRedisClient(redisUrl, { maxRetriesPerRequest: null });
  const inspector = new Queue(queueName, { connection: cleanup });

  const jobUrl = (path: string): string => `http://${HOST}:${fixture.port}${path}`;

  async function waitForTerminal(id: string): Promise<{ status: string; stage: string; error: { code: string } | null; extractedData: Record<string, unknown> | null; jobId: string | null }> {
    const deadline = Date.now() + 40_000;
    for (;;) {
      const res = await agent.get(`/api/extractions/${id}`);
      const task = (res.body as { data: { task: { status: string; stage: string; error: { code: string } | null; extractedData: Record<string, unknown> | null; jobId: string | null } } }).data.task;
      if (task.status === 'COMPLETED' || task.status === 'FAILED') {
        return task;
      }
      if (Date.now() > deadline) {
        throw new Error(`task still ${task.status}/${task.stage} after 40s`);
      }
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
  }

  beforeAll(async () => {
    await startTestDatabase();
    await Promise.all([User.init(), Job.init(), ExtractionTask.init()]);

    fixture = await startFixtureServer((req, res) => {
      const path = (req.url ?? '').split('?')[0];
      if (path === '/robots.txt') {
        res.writeHead(200, { 'content-type': 'text/plain' });
        return void res.end('User-agent: *\nDisallow: /private\n');
      }
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end(`<!doctype html><html><head><title>T</title><script type="application/ld+json">${posting}</script></head><body><main><h1>Platform Engineer</h1><p>You bring 3+ years.</p></main></body></html>`);
    });
    const ports = new Set([String(fixture.port)]);
    const dns = {
      resolveHost: () => Promise.resolve(['127.0.0.1']),
      isAddressAllowed: (address: string) => address === '127.0.0.1',
    };

    fetcher = createPlaywrightFetcher({ navigationTimeoutMs: 8000, taskTimeoutMs: 30_000, proxy: { allowedPorts: ports, dns } });
    handle = startExtractionWorker({
      redisUrl,
      queueName,
      concurrency: 2,
      deps: {
        reader: { fetcher, obeysRobots: true, linkedIn: false },
        robots: createRobotsChecker({ url: { allowedPorts: ports }, fetch: { dns } }),
        aiFor: createAiResolver({
          encryptionSecret: TEST_ENCRYPTION_SECRET,
          createExtractor: () =>
            createGeminiExtractor({ models: ['scripted'], transport: { generate: () => Promise.resolve(geminiAnswer) } }),
        }),
        extraRestrictedDomains: [],
        allowedPorts: ports,
      },
    });
    producer = createExtractionProducer(redisUrl, queueName);

    app = createApp({ extraction: { queue: producer, encryptionSecret: TEST_ENCRYPTION_SECRET, allowedPorts: ports } });
    registerFakeGoogleStrategy();
    agent = await loginAgent(app, { sub: 'e2e-user', email: 'e2e@example.com', email_verified: true, name: 'E2E' });
    await saveTestKeyFor('e2e@example.com');
  });

  afterAll(async () => {
    await handle.close();
    await fetcher.close();
    await producer.close();
    await inspector.obliterate({ force: true });
    await inspector.close();
    cleanup.disconnect();
    await fixture.close();
    await clearTestDatabase();
    await stopTestDatabase();
  });

  it('extracts a page, lets the user review it, and creates the Job only on confirm', async () => {
    const submitted = await agent.post('/api/extractions').send({ url: jobUrl('/job') });
    expect(submitted.status).toBe(202);
    const id = (submitted.body as { data: { task: { id: string } } }).data.task.id;

    const task = await waitForTerminal(id);

    expect(task).toMatchObject({ status: 'COMPLETED', stage: 'COMPLETED', error: null, jobId: null });
    expect(task.extractedData).toMatchObject({ title: 'Platform Engineer', company: 'Fixture Co', location: 'Pune, IN', experience: '3+ years', usedAi: true });
    expect(await Job.countDocuments()).toBe(0); // extraction alone never creates a Job
    expect(fixture.hits.map((hit) => hit.url)).toEqual(['/robots.txt', '/job']);
    expect(fixture.hits.every((hit) => hit.userAgent?.startsWith('JobVaultBot'))).toBe(true);

    const first = await agent.post(`/api/extractions/${id}/confirm`).send({ title: 'Platform Engineer', company: 'Fixture Co', visibility: 'PRIVATE' });
    const again = await agent.post(`/api/extractions/${id}/confirm`).send({ title: 'Platform Engineer', company: 'Fixture Co', visibility: 'PRIVATE' });
    expect(first.status).toBe(201);
    expect(again.status).toBe(200);
    expect(await Job.countDocuments()).toBe(1);
    expect((first.body as { data: { job: { sourceUrl: string } } }).data.job.sourceUrl).toBe(jobUrl('/job'));
  });

  it('fails a page that robots.txt disallows without ever requesting it', async () => {
    fixture.hits.length = 0;
    const submitted = await agent.post('/api/extractions').send({ url: jobUrl('/private/role') });
    const id = (submitted.body as { data: { task: { id: string } } }).data.task.id;

    const task = await waitForTerminal(id);

    expect(task).toMatchObject({ status: 'FAILED', error: { code: 'SITE_RESTRICTED' }, extractedData: null });
    // robots.txt for this origin is already cached from the first test, so it is not fetched again.
    expect(fixture.hits.map((hit) => hit.url)).toEqual([]);
  });

  it('refuses LinkedIn at the API: no task and nothing queued', async () => {
    const before = await ExtractionTask.countDocuments();

    const res = await agent.post('/api/extractions').send({ url: 'https://www.linkedin.com/jobs/view/4500977840/' });

    expect(res.status).toBe(422);
    expect(await ExtractionTask.countDocuments()).toBe(before);
    expect(await inspector.getJobCounts('waiting', 'active', 'delayed')).toEqual({ waiting: 0, active: 0, delayed: 0 });
  });
});

describe.skipIf(ready)('extraction end to end (skipped)', () => {
  it.skip(`needs Redis (${redisUp ? 'up' : 'down'}) and Chromium (${chromiumInstalled ? 'installed' : 'missing'})`, () => undefined);
});
