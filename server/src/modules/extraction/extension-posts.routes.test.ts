import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../app.js';
import { loginAgent, registerFakeGoogleStrategy, type TestGoogleClaims } from '../../test/auth.js';
import { saveTestKeyFor, TEST_ENCRYPTION_SECRET } from '../../test/ai-key.js';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from '../../test/database.js';
import { AiKey } from '../ai-keys/ai-key.model.js';
import { User } from '../auth/user.model.js';
import { Job } from '../jobs/job.model.js';
import { ExtractionTask, EXTENSION_TASK_TTL_MS, type ICapturedPost } from './extraction.model.js';
import type { ExtractionRouterOptions } from './extraction.routes.js';
import type { ExtractionQueue, ExtractionTaskView } from './extraction.service.js';

type Agent = ReturnType<typeof request.agent>;

interface ErrorBody {
  success: false;
  error: { code: string; message: string; details?: unknown };
}
interface TaskBody {
  success: true;
  data: { task: ExtractionTaskView };
}
interface PendingBody {
  success: true;
  data: {
    tasks: ExtractionTaskView[];
    pagination: { page: number; limit: number; total: number; totalPages: number };
    sites: { value: string; count: number }[];
  };
}
interface BatchResult {
  clientId: string;
  outcome: 'CREATED' | 'PENDING' | 'ALREADY_ADDED' | 'REFUSED';
  taskId: string | null;
  error: { code: string; message: string } | null;
}
interface BatchBody {
  success: true;
  data: { results: BatchResult[] };
}

const aliceClaims: TestGoogleClaims = {
  sub: 'google-alice',
  email: 'alice@example.com',
  email_verified: true,
  name: 'Alice',
};
const bobClaims: TestGoogleClaims = {
  sub: 'google-bob',
  email: 'bob@example.com',
  email_verified: true,
  name: 'Bob',
};

const POST_URL = 'https://www.linkedin.com/feed/update/urn:li:activity:123';
const JOB_URL = 'https://www.linkedin.com/jobs/view/42';
const PAGE_URL = 'https://example.com/jobs/1';

const captured = (overrides: Partial<ICapturedPost> = {}): ICapturedPost => ({
  kind: 'POST',
  text: 'We are hiring a React Developer in Bengaluru.',
  cutOff: false,
  author: 'Asha R.',
  title: null,
  company: null,
  location: null,
  ...overrides,
});

const batchPost = (clientId: string, overrides: Record<string, unknown> = {}) => ({
  clientId,
  kind: 'POST',
  sourceUrl: POST_URL,
  text: 'We are hiring a React Developer in Bengaluru.',
  cutOff: false,
  author: 'Asha R.',
  title: null,
  company: null,
  location: null,
  audience: 'PUBLIC',
  ...overrides,
});

function fakeQueue(): ExtractionQueue {
  return {
    enqueue: vi.fn((taskId: string, options?: { background?: boolean; retry?: number }) => {
      enqueued.push({ taskId, options });
      return Promise.resolve();
    }),
  };
}

let enqueued: { taskId: string; options?: { background?: boolean; retry?: number } }[];
let queue: ExtractionQueue;
let clock: Date;
let ctx: { app: ReturnType<typeof createApp>; alice: Agent; bob: Agent };

async function harness(options: Partial<ExtractionRouterOptions> = {}) {
  const app = createApp({
    extraction: {
      queue,
      encryptionSecret: TEST_ENCRYPTION_SECRET,
      now: () => clock,
      ...options,
    },
  });
  registerFakeGoogleStrategy();
  const agents = { alice: await loginAgent(app, aliceClaims), bob: await loginAgent(app, bobClaims) };
  await Promise.all([aliceClaims, bobClaims].map(({ email }) => saveTestKeyFor(email)));
  return { app, ...agents };
}

const payload = (posts: unknown[]) => ({ posts });
const sendBatch = (agent: Agent, posts: unknown[]) => agent.post('/api/extractions/batch').send(payload(posts));
const resultsOf = (res: request.Response): BatchResult[] => (res.body as BatchBody).data.results;
const userIdOf = async (email: string): Promise<string> => {
  const user = await User.findOne({ email }).lean();
  if (!user) throw new Error('user missing');
  return user._id.toString();
};

async function seedTask(
  userId: string,
  overrides: Record<string, unknown> = {},
): Promise<string> {
  const task = await ExtractionTask.create({
    userId,
    origin: 'EXTENSION',
    sourceUrl: POST_URL,
    captured: captured(),
    audience: 'PUBLIC',
    ...overrides,
  });
  return task._id.toString();
}

async function setCreatedAt(id: string, when: Date): Promise<void> {
  await ExtractionTask.updateOne({ _id: id }, { $set: { createdAt: when } }, { overwriteImmutable: true });
}

beforeAll(async () => {
  await startTestDatabase();
  await Promise.all([User.init(), Job.init(), ExtractionTask.init(), AiKey.init()]);
});
afterAll(stopTestDatabase);
beforeEach(async () => {
  await clearTestDatabase();
  enqueued = [];
  queue = fakeQueue();
  clock = new Date();
  ctx = await harness();
});

describe('authentication and request validation', () => {
  it.each([
    ['post', '/api/extractions/batch'],
    ['get', '/api/extractions/pending'],
    ['post', '/api/extractions/665f1c2e9b1e8a0012340001/retry'],
    ['post', '/api/extractions/665f1c2e9b1e8a0012340001/dismiss'],
  ] as const)('requires a session for %s %s', async (method, path) => {
    const res = await request(ctx.app)[method](path).send({});

    expect(res.status).toBe(401);
    expect((res.body as ErrorBody).error.code).toBe('UNAUTHORIZED');
  });

  it('accepts at most 10 posts in one request', async () => {
    const ten = Array.from({ length: 10 }, (_, index) => batchPost(`p${index}`));
    const eleven = Array.from({ length: 11 }, (_, index) => batchPost(`p${index}`));

    expect((await sendBatch(ctx.alice, [])).status).toBe(400);
    expect((await sendBatch(ctx.alice, eleven)).status).toBe(400);
    expect((await sendBatch(ctx.alice, ten)).status).toBe(200);
  });

  it.each([
    ['an empty text for a POST', batchPost('p1', { text: '' })],
    ['a whitespace text for a POST', batchPost('p1', { text: '   ' })],
    ['a JOB with no sourceUrl', batchPost('p1', { kind: 'JOB', sourceUrl: null })],
    ['a PAGE with no sourceUrl', batchPost('p1', { kind: 'PAGE', sourceUrl: null })],
    ['a 20,001 character text', batchPost('p1', { text: 'x'.repeat(20_001) })],
    ['an empty clientId', batchPost('')],
    ['a 201 character clientId', batchPost('c'.repeat(201))],
    ['an over-long author', batchPost('p1', { author: 'a'.repeat(201) })],
    ['an unknown audience', batchPost('p1', { audience: 'FRIENDS' })],
    ['an unknown field', { ...batchPost('p1'), extra: true }],
  ])('rejects %s with 400 VALIDATION_ERROR and stores nothing', async (_label, post) => {
    const res = await sendBatch(ctx.alice, [post]);

    expect(res.status).toBe(400);
    expect((res.body as ErrorBody).error.code).toBe('VALIDATION_ERROR');
    expect(await ExtractionTask.countDocuments()).toBe(0);
    expect(enqueued).toEqual([]);
  });

  it('rejects duplicate clientIds in one request', async () => {
    const res = await sendBatch(ctx.alice, [batchPost('same'), batchPost('same', { sourceUrl: JOB_URL, kind: 'JOB' })]);

    expect(res.status).toBe(400);
    expect(await ExtractionTask.countDocuments()).toBe(0);
  });

  it('accepts exactly 20,000 characters and text for PAGE and JOB', async () => {
    const res = await sendBatch(ctx.alice, [
      batchPost('post', { text: 'x'.repeat(20_000) }),
      batchPost('job', { kind: 'JOB', sourceUrl: JOB_URL, text: 'Job text' }),
      batchPost('page', { kind: 'PAGE', sourceUrl: PAGE_URL, text: '' }),
    ]);

    expect(res.status).toBe(200);
    expect(resultsOf(res).map((result) => result.outcome)).toEqual(['CREATED', 'CREATED', 'CREATED']);
  });
});

describe('POST /api/extractions/batch: links and creation', () => {
  it('creates an EXTENSION task for a complete post, stores its text and queues it as a background job', async () => {
    const res = await sendBatch(ctx.alice, [batchPost('p1', { audience: 'LIMITED' })]);

    expect(res.status).toBe(200);
    const [result] = resultsOf(res);
    expect(result).toMatchObject({ clientId: 'p1', outcome: 'CREATED', error: null });
    expect(result?.taskId).toMatch(/^[0-9a-f]{24}$/);
    const stored = await ExtractionTask.findById(result?.taskId).lean();
    expect(stored).toMatchObject({
      origin: 'EXTENSION',
      sourceUrl: POST_URL,
      audience: 'LIMITED',
      status: 'QUEUED',
      stage: 'QUEUED',
      dismissedAt: null,
      startedAt: null,
      captured: captured(),
    });
    if (!stored) throw new Error('task missing');
    expect(stored.expiresAt.getTime() - clock.getTime()).toBeGreaterThanOrEqual(EXTENSION_TASK_TTL_MS - 1000);
    expect(stored.queuedAt.getTime()).toBeGreaterThanOrEqual(clock.getTime() - 1000);
    expect(enqueued).toEqual([{ taskId: result?.taskId, options: { background: true } }]);
  });

  it('accepts a post without a link and with no author', async () => {
    const res = await sendBatch(ctx.alice, [batchPost('p1', { sourceUrl: null, author: null })]);

    expect(resultsOf(res)[0]?.outcome).toBe('CREATED');
    const stored = await ExtractionTask.findById(resultsOf(res)[0]?.taskId).lean();
    expect(stored?.sourceUrl).toBeNull();
    expect(stored?.captured?.author).toBeNull();
  });

  it.each([
    ['https://www.linkedin.com/feed/update/urn:li:ugcPost:456/', 'https://www.linkedin.com/feed/update/urn:li:ugcPost:456'],
    ['https://www.linkedin.com/feed/update/urn:li:share:789', 'https://www.linkedin.com/feed/update/urn:li:share:789'],
    ['https://www.linkedin.com/posts/jane_hiring-123?x=1', 'https://www.linkedin.com/posts/jane_hiring-123'],
  ])('accepts a POST link %s in canonical form', async (url, canonical) => {
    const res = await sendBatch(ctx.alice, [batchPost('p1', { sourceUrl: url })]);

    expect(resultsOf(res)[0]?.outcome).toBe('CREATED');
    expect((await ExtractionTask.findById(resultsOf(res)[0]?.taskId).lean())?.sourceUrl).toBe(canonical);
  });

  it('accepts a LinkedIn job link and a public page link, without the fragment', async () => {
    const res = await sendBatch(ctx.alice, [
      batchPost('job', { kind: 'JOB', sourceUrl: 'https://in.linkedin.com/jobs/view/role-42/?trk=x', text: 'Job text' }),
      batchPost('page', { kind: 'PAGE', sourceUrl: `${PAGE_URL}#top`, text: '' }),
    ]);

    expect(resultsOf(res).map((result) => result.outcome)).toEqual(['CREATED', 'CREATED']);
    expect((await ExtractionTask.findById(resultsOf(res)[0]?.taskId).lean())?.sourceUrl).toBe(JOB_URL);
    expect((await ExtractionTask.findById(resultsOf(res)[1]?.taskId).lean())?.sourceUrl).toBe(PAGE_URL);
  });

  it.each([
    ['a POST with a LinkedIn job link', batchPost('p1', { sourceUrl: JOB_URL })],
    ['a JOB with a LinkedIn post link', batchPost('p1', { kind: 'JOB', sourceUrl: POST_URL })],
    ['a PAGE on LinkedIn while LinkedIn reading is off', batchPost('p1', { kind: 'PAGE', sourceUrl: POST_URL })],
    ['a PAGE with a private address', batchPost('p1', { kind: 'PAGE', sourceUrl: 'http://127.0.0.1/job' })],
    ['a PAGE with a restricted domain', batchPost('p1', { kind: 'PAGE', sourceUrl: 'https://lnkd.in/abc123' })],
    ['an unsafe LinkedIn urn', batchPost('p1', { sourceUrl: 'https://www.linkedin.com/feed/update/urn:li:comment:1' })],
    ['a malformed link', batchPost('p1', { sourceUrl: 'not a url' })],
  ])('refuses %s with LINK_NOT_ALLOWED and keeps processing the batch', async (_label, post) => {
    const res = await sendBatch(ctx.alice, [post, batchPost('ok')]);

    expect(res.status).toBe(200);
    const [refused, created] = resultsOf(res);
    expect(refused).toMatchObject({ outcome: 'REFUSED', taskId: null, error: { code: 'LINK_NOT_ALLOWED' } });
    expect(refused?.error?.message).toBe("This link can't be read. Use a public http or https link to the job page or post.");
    expect(created?.outcome).toBe('CREATED');
    expect(await ExtractionTask.countDocuments()).toBe(1);
  });

  it('accepts a POST and a JOB from another website without the fragment and keeps query parameters', async () => {
    const res = await sendBatch(ctx.alice, [
      batchPost('post', { sourceUrl: 'https://x.com/asha/status/1?s=20#top' }),
      batchPost('job', { kind: 'JOB', sourceUrl: 'http://jobs.example.com/role/42?utm=x#apply', text: '' }),
    ]);

    expect(res.status).toBe(200);
    expect(resultsOf(res).map((result) => result.outcome)).toEqual(['CREATED', 'CREATED']);
    const postTask = await ExtractionTask.findById(resultsOf(res)[0]?.taskId).lean();
    const jobTask = await ExtractionTask.findById(resultsOf(res)[1]?.taskId).lean();
    expect(postTask?.sourceUrl).toBe('https://x.com/asha/status/1?s=20');
    expect(jobTask?.sourceUrl).toBe('http://jobs.example.com/role/42?utm=x');
    expect(jobTask?.captured).toMatchObject({ kind: 'JOB', text: '' });
  });

  it('accepts an empty-text JOB from a job board while LinkedIn reading is off', async () => {
    const res = await sendBatch(ctx.alice, [
      batchPost('job', {
        kind: 'JOB',
        sourceUrl: 'https://www.naukri.com/job-listings-data-analyst-123',
        text: '',
        title: 'Data Analyst',
        company: 'Acme',
        location: 'Pune',
      }),
    ]);

    expect(res.status).toBe(200);
    expect(resultsOf(res)[0]).toMatchObject({ clientId: 'job', outcome: 'CREATED', error: null });
    expect(await ExtractionTask.countDocuments()).toBe(1);
  });

  it('does not treat a look-alike LinkedIn host as LinkedIn', async () => {
    const res = await sendBatch(ctx.alice, [
      batchPost('post', { sourceUrl: 'https://www.linkedin.com.evil.example/post' }),
    ]);

    expect(resultsOf(res)[0]?.outcome).toBe('CREATED');
    expect((await ExtractionTask.findById(resultsOf(res)[0]?.taskId).lean())?.sourceUrl).toBe(
      'https://www.linkedin.com.evil.example/post',
    );
  });

  it.each([
    ['a private address', 'http://127.0.0.1/job'],
    ['a link-local address', 'http://169.254.169.254/latest/meta-data'],
    ['embedded credentials', 'https://user:pass@example.com/job'],
    ['a port other than 80 or 443', 'https://example.com:8080/job'],
    ['an unsafe scheme', 'ftp://example.com/job'],
  ])('refuses a non-LinkedIn %s for POST and JOB with LINK_NOT_ALLOWED', async (_label, url) => {
    const res = await sendBatch(ctx.alice, [
      batchPost('post', { sourceUrl: url }),
      batchPost('job', { kind: 'JOB', sourceUrl: url, text: 'Job text' }),
    ]);

    expect(res.status).toBe(200);
    const results = resultsOf(res);
    expect(results.map((result) => result.outcome)).toEqual(['REFUSED', 'REFUSED']);
    for (const result of results) {
      expect(result).toMatchObject({ taskId: null, error: { code: 'LINK_NOT_ALLOWED' } });
      expect(result.error?.message).toBe("This link can't be read. Use a public http or https link to the job page or post.");
    }
    expect(await ExtractionTask.countDocuments()).toBe(0);
    expect(enqueued).toEqual([]);
  });

  it('refuses a configured blocked domain for a POST and a JOB from a website', async () => {
    const custom = await harness({ extraRestrictedDomains: ['blocked.example'] });
    const res = await sendBatch(custom.alice, [
      batchPost('post', { sourceUrl: 'https://blocked.example/post' }),
      batchPost('job', { kind: 'JOB', sourceUrl: 'https://sub.blocked.example/job', text: 'Job text' }),
    ]);

    expect(resultsOf(res).map((result) => result.outcome)).toEqual(['REFUSED', 'REFUSED']);
    for (const result of resultsOf(res)) {
      expect(result).toMatchObject({ error: { code: 'LINK_NOT_ALLOWED' } });
    }
    expect(await ExtractionTask.countDocuments()).toBe(0);
  });

  it('refuses an empty-text LinkedIn JOB with DESCRIPTION_NEEDED while LinkedIn reading is off', async () => {
    const res = await sendBatch(ctx.alice, [
      batchPost('job', { kind: 'JOB', sourceUrl: JOB_URL, text: '' }),
      batchPost('page', { kind: 'PAGE', sourceUrl: PAGE_URL, text: '' }),
    ]);

    expect(resultsOf(res)[0]).toEqual({
      clientId: 'job',
      outcome: 'REFUSED',
      taskId: null,
      error: {
        code: 'DESCRIPTION_NEEDED',
        message: 'Open this job on LinkedIn once, so that its description can be read.',
      },
    });
    expect(resultsOf(res)[1]?.outcome).toBe('CREATED');
  });

  it('lets an empty-text JOB and a LinkedIn PAGE through when LinkedIn reading is on', async () => {
    const custom = await harness({ allowLinkedIn: true });

    const res = await sendBatch(custom.alice, [
      batchPost('job', { kind: 'JOB', sourceUrl: JOB_URL, text: '' }),
      batchPost('page', { kind: 'PAGE', sourceUrl: POST_URL, text: '' }),
    ]);

    expect(resultsOf(res).map((result) => result.outcome)).toEqual(['CREATED', 'CREATED']);
    expect(await ExtractionTask.countDocuments()).toBe(2);
  });

  it('answers PENDING for the same post twice in one request and creates one task', async () => {
    const res = await sendBatch(ctx.alice, [batchPost('first'), batchPost('second')]);

    const [first, second] = resultsOf(res);
    expect(first?.outcome).toBe('CREATED');
    expect(second).toMatchObject({ clientId: 'second', outcome: 'PENDING', taskId: first?.taskId, error: null });
    expect(await ExtractionTask.countDocuments()).toBe(1);
    expect(enqueued).toHaveLength(1);
  });

  it('answers PENDING for the same unlinked captured text in one request', async () => {
    const post = { sourceUrl: null, text: 'We are hiring a designer.' };
    const res = await sendBatch(ctx.alice, [batchPost('first', post), batchPost('second', post)]);

    const [first, second] = resultsOf(res);
    expect(first?.outcome).toBe('CREATED');
    expect(second).toMatchObject({ outcome: 'PENDING', taskId: first?.taskId });
    expect(await ExtractionTask.countDocuments()).toBe(1);
  });

  it('answers PENDING for an own unfinished extension task and for a completed unconfirmed one', async () => {
    const aliceId = await userIdOf(aliceClaims.email);
    const unfinished = await seedTask(aliceId, { sourceUrl: JOB_URL, status: 'PROCESSING' });
    const completed = await seedTask(aliceId, { status: 'COMPLETED', jobId: null });

    const res = await sendBatch(ctx.alice, [
      batchPost('job', { kind: 'JOB', sourceUrl: JOB_URL, text: 'Text' }),
      batchPost('post'),
    ]);

    expect(resultsOf(res)[0]).toMatchObject({ outcome: 'PENDING', taskId: unfinished.toString() });
    expect(resultsOf(res)[1]).toMatchObject({ outcome: 'PENDING', taskId: completed.toString() });
  });

  it('does not count an unsaved pasted link as PENDING, because it is not on Pending posts', async () => {
    const aliceId = await userIdOf(aliceClaims.email);
    await seedTask(aliceId, { origin: 'LINK', captured: null, status: 'FAILED', errorCode: 'NOTHING_EXTRACTED' });

    const res = await sendBatch(ctx.alice, [batchPost('post')]);

    expect(resultsOf(res)[0]?.outcome).toBe('CREATED');
    const pending = (await ctx.alice.get('/api/extractions/pending')).body as PendingBody;
    expect(pending.data.tasks.map((task) => task.id)).toEqual([resultsOf(res)[0]?.taskId]);
  });

  it('does not count dismissed or expired tasks as PENDING, and answers ALREADY_ADDED for a confirmed one', async () => {
    const aliceId = await userIdOf(aliceClaims.email);
    await seedTask(aliceId, { sourceUrl: 'https://www.linkedin.com/feed/update/urn:li:activity:1', dismissedAt: new Date() });
    await seedTask(aliceId, {
      sourceUrl: 'https://www.linkedin.com/feed/update/urn:li:activity:2',
      expiresAt: new Date(clock.getTime() - 1000),
    });
    const confirmed = await seedTask(aliceId, {
      sourceUrl: 'https://www.linkedin.com/feed/update/urn:li:activity:3',
      status: 'COMPLETED',
      jobId: new mongoose.Types.ObjectId(),
    });

    const res = await sendBatch(ctx.alice, [
      batchPost('one', { sourceUrl: 'https://www.linkedin.com/feed/update/urn:li:activity:1' }),
      batchPost('two', { sourceUrl: 'https://www.linkedin.com/feed/update/urn:li:activity:2' }),
      batchPost('three', { sourceUrl: 'https://www.linkedin.com/feed/update/urn:li:activity:3' }),
    ]);

    const results = resultsOf(res);
    expect(results.slice(0, 2).map((result) => result.outcome)).toEqual(['CREATED', 'CREATED']);
    expect(results[2]).toMatchObject({ outcome: 'ALREADY_ADDED', taskId: confirmed.toString() });
  });

  it('answers ALREADY_ADDED for an own job with the address, and does not let another user block it', async () => {
    const aliceId = await userIdOf(aliceClaims.email);
    const bobId = await userIdOf(bobClaims.email);
    await Job.create({
      title: 'Role',
      company: 'Acme',
      sourceUrl: JOB_URL,
      visibility: 'PRIVATE',
      createdBy: aliceId,
    });

    const own = await sendBatch(ctx.alice, [batchPost('own', { kind: 'JOB', sourceUrl: JOB_URL, text: 'Text' })]);
    const other = await sendBatch(ctx.bob, [batchPost('other', { kind: 'JOB', sourceUrl: JOB_URL, text: 'Text' })]);

    expect(resultsOf(own)[0]).toMatchObject({ outcome: 'ALREADY_ADDED', taskId: null, error: null });
    expect(resultsOf(other)[0]?.outcome).toBe('CREATED');
    expect(await ExtractionTask.countDocuments({ userId: bobId })).toBe(1);
  });

  it('answers ALREADY_ADDED for an own confirmed task, with its id', async () => {
    const aliceId = await userIdOf(aliceClaims.email);
    const confirmed = await seedTask(aliceId, { status: 'COMPLETED', jobId: new mongoose.Types.ObjectId() });

    const res = await sendBatch(ctx.alice, [batchPost('post')]);

    expect(resultsOf(res)[0]).toMatchObject({ outcome: 'ALREADY_ADDED', taskId: confirmed.toString() });
  });

  it('ignores a deleted own job for ALREADY_ADDED', async () => {
    const aliceId = await userIdOf(aliceClaims.email);
    await Job.create({
      title: 'Role',
      company: 'Acme',
      sourceUrl: JOB_URL,
      visibility: 'PRIVATE',
      createdBy: aliceId,
      deletedAt: new Date(),
    });

    const res = await sendBatch(ctx.alice, [batchPost('job', { kind: 'JOB', sourceUrl: JOB_URL, text: 'Text' })]);

    expect(resultsOf(res)[0]?.outcome).toBe('CREATED');
  });

  it('enforces the 50-per-24-hour limit in the middle of a batch, and counts dismissed tasks', async () => {
    const limited = await harness({ limits: { maxActivePerUser: 1, maxTasksPerUserPerDay: 3 } });
    const aliceId = await userIdOf(aliceClaims.email);
    await seedTask(aliceId, { dismissedAt: new Date() });

    const res = await sendBatch(limited.alice, [
      batchPost('1', { sourceUrl: 'https://www.linkedin.com/feed/update/urn:li:activity:11' }),
      batchPost('2', { sourceUrl: 'https://www.linkedin.com/feed/update/urn:li:activity:12' }),
      batchPost('3', { sourceUrl: 'https://www.linkedin.com/feed/update/urn:li:activity:13' }),
      batchPost('4', { sourceUrl: 'https://www.linkedin.com/feed/update/urn:li:activity:14' }),
    ]);

    const results = resultsOf(res);
    expect(results.slice(0, 2).map((result) => result.outcome)).toEqual(['CREATED', 'CREATED']);
    expect(results[2]).toMatchObject({
      clientId: '3',
      outcome: 'REFUSED',
      taskId: null,
      error: { code: 'EXTRACTION_LIMIT_REACHED', message: expect.any(String) as string },
    });
    expect(results[3]).toMatchObject({ outcome: 'REFUSED', error: { code: 'EXTRACTION_LIMIT_REACHED' } });
    expect(await ExtractionTask.countDocuments()).toBe(3);
    expect(enqueued).toHaveLength(2);
  });

  it('does not apply the two-at-a-time limit to a batch, and does not count tasks older than 24 hours', async () => {
    const aliceId = await userIdOf(aliceClaims.email);
    const old = await seedTask(aliceId, { origin: 'LINK', sourceUrl: 'https://example.com/old' });
    await setCreatedAt(old, new Date(clock.getTime() - 25 * 60 * 60 * 1000));
    await seedTask(aliceId, { origin: 'LINK', sourceUrl: 'https://example.com/active-1' });
    await seedTask(aliceId, { origin: 'LINK', sourceUrl: 'https://example.com/active-2' });
    const limited = await harness({ limits: { maxActivePerUser: 2, maxTasksPerUserPerDay: 4 } });

    const res = await sendBatch(limited.alice, [
      batchPost('1', { sourceUrl: 'https://www.linkedin.com/feed/update/urn:li:activity:21' }),
      batchPost('2', { sourceUrl: 'https://www.linkedin.com/feed/update/urn:li:activity:22' }),
    ]);

    expect(resultsOf(res).map((result) => result.outcome)).toEqual(['CREATED', 'CREATED']);
  });

  it('marks a failed enqueue as FAILED QUEUE_UNAVAILABLE and still answers CREATED', async () => {
    const failing: ExtractionQueue = {
      enqueue: () => Promise.reject(new Error('redis://:secret@down')),
    };
    const custom = await harness({ queue: failing });

    const res = await sendBatch(custom.alice, [batchPost('p1')]);

    expect(res.status).toBe(200);
    const [result] = resultsOf(res);
    expect(result).toMatchObject({ outcome: 'CREATED', error: null });
    const stored = await ExtractionTask.findById(result?.taskId).lean();
    expect(stored).toMatchObject({
      status: 'FAILED',
      stage: 'FAILED',
      errorCode: 'QUEUE_UNAVAILABLE',
      errorMessage: 'Reading links is not available right now. Try again later, or enter the details yourself.',
    });
    expect(JSON.stringify(stored)).not.toContain('secret');
  });

  it('needs a working Gemini key for the whole request, storing nothing', async () => {
    await AiKey.deleteMany({});

    const res = await sendBatch(ctx.alice, [batchPost('p1')]);

    expect(res.status).toBe(409);
    expect((res.body as ErrorBody).error.code).toBe('AI_KEY_REQUIRED');
    expect(await ExtractionTask.countDocuments()).toBe(0);
    expect(enqueued).toEqual([]);
  });

  it.each([
    ['no queue', { queue: null }],
    ['no encryption secret', { encryptionSecret: null }],
  ])('answers 503 EXTRACTION_UNAVAILABLE with %s', async (_label, options) => {
    const custom = await harness(options);

    const res = await sendBatch(custom.alice, [batchPost('p1')]);

    expect(res.status).toBe(503);
    expect((res.body as ErrorBody).error.code).toBe('EXTRACTION_UNAVAILABLE');
    expect(await ExtractionTask.countDocuments()).toBe(0);
  });
});

describe('GET /api/extractions/pending', () => {
  it('lists only the caller’s own undisposed extension posts, newest first, with short text and pages', async () => {
    const aliceId = await userIdOf(aliceClaims.email);
    const bobId = await userIdOf(bobClaims.email);
    const older = await seedTask(aliceId, {
      sourceUrl: null,
      captured: captured({ text: 'a'.repeat(500), cutOff: true }),
      audience: 'LIMITED',
    });
    const newer = await seedTask(aliceId, { sourceUrl: 'https://www.linkedin.com/feed/update/urn:li:activity:9' });
    await setCreatedAt(older, new Date(clock.getTime() - 60_000));
    await setCreatedAt(newer, new Date(clock.getTime() - 30_000));
    await seedTask(aliceId, { origin: 'LINK', sourceUrl: 'https://example.com/link' });
    await seedTask(aliceId, { dismissedAt: new Date() });
    await seedTask(aliceId, { status: 'COMPLETED', jobId: new mongoose.Types.ObjectId() });
    await seedTask(aliceId, { expiresAt: new Date(clock.getTime() - 1000) });
    await seedTask(bobId, { sourceUrl: 'https://www.linkedin.com/feed/update/urn:li:activity:10' });

    const res = await ctx.alice.get('/api/extractions/pending');

    expect(res.status).toBe(200);
    const body = (res.body as PendingBody).data;
    expect(body.tasks.map((task) => task.id)).toEqual([newer.toString(), older.toString()]);
    expect(body.pagination).toEqual({ page: 1, limit: 20, total: 2, totalPages: 1 });
    expect(body.sites).toEqual([
      { value: 'LINKEDIN', count: 1 },
      { value: 'OTHER', count: 1 },
    ]);
    expect(body.tasks[0]).toMatchObject({ origin: 'EXTENSION', audience: 'PUBLIC', captured: captured() });
    expect(body.tasks[1]).toMatchObject({
      origin: 'EXTENSION',
      audience: 'LIMITED',
      sourceUrl: null,
      captured: { ...captured({ text: 'a'.repeat(500), cutOff: true }), text: 'a'.repeat(200) },
    });
    const stored = await ExtractionTask.findById(older).lean();
    expect(stored?.captured?.text).toHaveLength(500);
  });

  it('pages with page and limit, limiting at 50', async () => {
    const aliceId = await userIdOf(aliceClaims.email);
    for (let index = 0; index < 5; index += 1) {
      const id = await seedTask(aliceId, { sourceUrl: `https://www.linkedin.com/feed/update/urn:li:activity:${index + 1}` });
      await setCreatedAt(id, new Date(clock.getTime() - (5 - index) * 1000));
    }

    const res = await ctx.alice.get('/api/extractions/pending?page=2&limit=2');

    expect(res.status).toBe(200);
    const body = (res.body as PendingBody).data;
    expect(body.pagination).toEqual({ page: 2, limit: 2, total: 5, totalPages: 3 });
    expect(body.tasks).toHaveLength(2);

    expect((await ctx.alice.get('/api/extractions/pending?limit=51')).status).toBe(400);
    expect((await ctx.alice.get('/api/extractions/pending?page=0')).status).toBe(400);
  });

  it('filters pending posts by website in own order, counts without the site choice, ignores other users and pages by choice', async () => {
    const aliceId = await userIdOf(aliceClaims.email);
    const bobId = await userIdOf(bobClaims.email);
    const linkedin1 = await seedTask(aliceId, {
      sourceUrl: 'https://www.linkedin.com/feed/update/urn:li:activity:31',
    });
    const linkedin2 = await seedTask(aliceId, {
      sourceUrl: 'https://www.linkedin.com/feed/update/urn:li:activity:32',
    });
    const naukri = await seedTask(aliceId, { sourceUrl: 'https://www.naukri.com/job/1' });
    const other = await seedTask(aliceId, { sourceUrl: 'https://example.com/job/1' });
    const unlinked = await seedTask(aliceId, { sourceUrl: null });
    await seedTask(bobId, { sourceUrl: 'https://www.naukri.com/job/bob' });

    const all = (await ctx.alice.get('/api/extractions/pending')).body as PendingBody;
    expect(all.data.sites).toEqual([
      { value: 'LINKEDIN', count: 2 },
      { value: 'NAUKRI', count: 1 },
      { value: 'OTHER', count: 2 },
    ]);

    const chosen = (
      await ctx.alice.get('/api/extractions/pending?site=LINKEDIN&site=NAUKRI')
    ).body as PendingBody;
    expect(chosen.data.tasks.map((task) => task.id).sort()).toEqual(
      [linkedin1, linkedin2, naukri].sort(),
    );
    expect(chosen.data.pagination).toMatchObject({ total: 3, totalPages: 1 });
    expect(chosen.data.sites).toEqual(all.data.sites);

    const otherOnly = (await ctx.alice.get('/api/extractions/pending?site=OTHER')).body as PendingBody;
    expect(otherOnly.data.tasks.map((task) => task.id).sort()).toEqual([other, unlinked].sort());
    expect(otherOnly.data.pagination).toMatchObject({ total: 2, totalPages: 1 });

    const paged = (
      await ctx.alice.get('/api/extractions/pending?site=LINKEDIN&limit=1&page=2')
    ).body as PendingBody;
    expect(paged.data.tasks).toHaveLength(1);
    expect(paged.data.pagination).toEqual({ page: 2, limit: 1, total: 2, totalPages: 2 });

    const none = (await ctx.alice.get('/api/extractions/pending?site=INDEED')).body as PendingBody;
    expect(none.data.tasks).toEqual([]);
    expect(none.data.pagination).toEqual({ page: 1, limit: 20, total: 0, totalPages: 0 });
    expect(none.data.sites).toContainEqual({ value: 'INDEED', count: 0 });
    expect(none.data.sites.map((option) => option.value)).toEqual([
      'LINKEDIN',
      'NAUKRI',
      'INDEED',
      'OTHER',
    ]);

    expect((await ctx.alice.get('/api/extractions/pending?site=FRIENDS')).status).toBe(400);
    const overLimit = Array.from({ length: 21 }, () => 'site=NAUKRI').join('&');
    expect((await ctx.alice.get(`/api/extractions/pending?${overLimit}`)).status).toBe(400);
  });

  it('fails stale tasks first using the extension wait rules', async () => {
    const aliceId = await userIdOf(aliceClaims.email);
    const queuedStale = await seedTask(aliceId, {
      status: 'QUEUED',
      queuedAt: new Date(clock.getTime() - 2 * 60 * 60 * 1000 - 1000),
      createdAt: new Date(clock.getTime() - 3 * 60 * 60 * 1000),
    });
    const processingStale = await seedTask(aliceId, {
      status: 'PROCESSING',
      queuedAt: new Date(clock.getTime() - 10 * 60 * 1000),
      startedAt: new Date(clock.getTime() - 5 * 60 * 1000 - 1000),
    });
    const queuedWaiting = await seedTask(aliceId, {
      status: 'QUEUED',
      queuedAt: new Date(clock.getTime() - 60 * 60 * 1000),
      createdAt: new Date(clock.getTime() - 10 * 60 * 1000),
    });
    const processingRunning = await seedTask(aliceId, {
      status: 'PROCESSING',
      startedAt: new Date(clock.getTime() - 60 * 1000),
    });

    const res = await ctx.alice.get('/api/extractions/pending');

    expect(res.status).toBe(200);
    expect((await ExtractionTask.findById(queuedStale).lean())).toMatchObject({
      status: 'FAILED',
      stage: 'FAILED',
      errorCode: 'TASK_TIMEOUT',
    });
    expect((await ExtractionTask.findById(processingStale).lean())).toMatchObject({
      status: 'FAILED',
      errorCode: 'TASK_TIMEOUT',
    });
    expect((await ExtractionTask.findById(queuedWaiting).lean())?.status).toBe('QUEUED');
    expect((await ExtractionTask.findById(processingRunning).lean())?.status).toBe('PROCESSING');
    const body = (res.body as PendingBody).data;
    expect(body.tasks.map((task) => task.id)).toEqual(
      expect.arrayContaining([queuedStale.toString(), processingStale.toString(), queuedWaiting.toString(), processingRunning.toString()]),
    );
  });
});

describe('POST /api/extractions/:id/retry', () => {
  it('puts a failed extension task back in the queue without counting towards the daily limit', async () => {
    const aliceId = await userIdOf(aliceClaims.email);
    const id = await seedTask(aliceId, {
      status: 'FAILED',
      stage: 'FAILED',
      errorCode: 'AI_UNAVAILABLE',
      errorMessage: 'Broken.',
      queuedAt: new Date(clock.getTime() - 60_000),
    });
    for (let index = 0; index < 50; index += 1) {
      const old = await seedTask(aliceId, { origin: 'LINK', sourceUrl: `https://example.com/${index}` });
      await setCreatedAt(old, new Date(clock.getTime() - 1000));
    }

    const res = await ctx.alice.post(`/api/extractions/${id}/retry`).send({});

    expect(res.status).toBe(200);
    const { task } = (res.body as TaskBody).data;
    expect(task).toMatchObject({
      id: id.toString(),
      status: 'QUEUED',
      stage: 'QUEUED',
      error: null,
      captured: captured(),
    });
    expect(task.expiresAt).toBeTruthy();
    const stored = await ExtractionTask.findById(id).lean();
    expect(stored?.queuedAt.getTime()).toBeGreaterThanOrEqual(clock.getTime() - 1000);
    expect(enqueued).toEqual([{ taskId: id.toString(), options: { background: true, retry: clock.getTime() } }]);
  });

  it('only enqueues once when clicked twice', async () => {
    const aliceId = await userIdOf(aliceClaims.email);
    const id = await seedTask(aliceId, { status: 'FAILED', stage: 'FAILED', errorCode: 'PAGE_TIMEOUT' });

    const first = await ctx.alice.post(`/api/extractions/${id}/retry`).send({});
    const second = await ctx.alice.post(`/api/extractions/${id}/retry`).send({});

    expect(first.status).toBe(200);
    expect(second.status).toBe(409);
    expect((second.body as ErrorBody).error.code).toBe('EXTRACTION_NOT_RETRYABLE');
    expect(enqueued).toHaveLength(1);
  });

  it('answers 409 for a task that is not a failed extension task', async () => {
    const aliceId = await userIdOf(aliceClaims.email);
    const queued = await seedTask(aliceId, { status: 'QUEUED' });
    const linkFailed = await seedTask(aliceId, { origin: 'LINK', sourceUrl: PAGE_URL, status: 'FAILED', stage: 'FAILED' });

    for (const id of [queued, linkFailed]) {
      const res = await ctx.alice.post(`/api/extractions/${id}/retry`).send({});
      expect(res.status).toBe(409);
      expect((res.body as ErrorBody).error.code).toBe('EXTRACTION_NOT_RETRYABLE');
    }
    expect(enqueued).toEqual([]);
  });

  it('needs a working key and leaves the task failed without queueing it', async () => {
    const aliceId = await userIdOf(aliceClaims.email);
    const id = await seedTask(aliceId, { status: 'FAILED', stage: 'FAILED', errorCode: 'AI_KEY_REJECTED' });
    await AiKey.deleteMany({});

    const res = await ctx.alice.post(`/api/extractions/${id}/retry`).send({});

    expect(res.status).toBe(409);
    expect((res.body as ErrorBody).error.code).toBe('AI_KEY_REQUIRED');
    expect((await ExtractionTask.findById(id).lean())?.status).toBe('FAILED');
    expect(enqueued).toEqual([]);
  });

  it('marks the task failed and answers 503 when queueing fails', async () => {
    const aliceId = await userIdOf(aliceClaims.email);
    const id = await seedTask(aliceId, { status: 'FAILED', stage: 'FAILED', errorCode: 'PAGE_TIMEOUT' });
    const failing: ExtractionQueue = { enqueue: () => Promise.reject(new Error('down')) };
    const custom = await harness({ queue: failing });

    const res = await custom.alice.post(`/api/extractions/${id}/retry`).send({});

    expect(res.status).toBe(503);
    expect((res.body as ErrorBody).error.code).toBe('EXTRACTION_UNAVAILABLE');
    expect(await ExtractionTask.findById(id).lean()).toMatchObject({
      status: 'FAILED',
      stage: 'FAILED',
      errorCode: 'QUEUE_UNAVAILABLE',
    });
  });

  it.each(['other user', 'unknown', 'expired', 'dismissed'] as const)('is 404 for an %s task', async (kind) => {
    const aliceId = await userIdOf(aliceClaims.email);
    const bobId = await userIdOf(bobClaims.email);
    let id: string;
    if (kind === 'other user') {
      id = await seedTask(bobId, { status: 'FAILED', stage: 'FAILED', errorCode: 'PAGE_TIMEOUT' });
    } else if (kind === 'unknown') {
      id = new mongoose.Types.ObjectId().toString();
    } else if (kind === 'expired') {
      id = await seedTask(aliceId, {
        status: 'FAILED',
        stage: 'FAILED',
        errorCode: 'PAGE_TIMEOUT',
        expiresAt: new Date(clock.getTime() - 1000),
      });
    } else {
      id = await seedTask(aliceId, {
        status: 'FAILED',
        stage: 'FAILED',
        errorCode: 'PAGE_TIMEOUT',
        dismissedAt: new Date(),
      });
    }

    const res = await ctx.alice.post(`/api/extractions/${id}/retry`).send({});

    expect(res.status).toBe(404);
  });
});

describe('POST /api/extractions/:id/dismiss', () => {
  it('hides the task, clears its captured text, and is idempotent', async () => {
    const aliceId = await userIdOf(aliceClaims.email);
    const id = await seedTask(aliceId, { status: 'COMPLETED', extractedData: { title: 'Role', company: 'Acme' } });

    const first = await ctx.alice.post(`/api/extractions/${id}/dismiss`).send({});
    const second = await ctx.alice.post(`/api/extractions/${id}/dismiss`).send({});

    expect(first.status).toBe(204);
    expect(first.text).toBe('');
    expect(second.status).toBe(204);
    const stored = await ExtractionTask.findById(id).lean();
    expect(stored?.dismissedAt).toBeInstanceOf(Date);
    expect(stored?.captured).toMatchObject({ ...captured(), text: '' });
    expect((await ctx.alice.get(`/api/extractions/${id}`)).status).toBe(404);
    expect((await ctx.alice.post(`/api/extractions/${id}/confirm`).send({ title: 'Role', company: 'Acme', visibility: 'PRIVATE' })).status).toBe(404);
    expect((await ctx.alice.post(`/api/extractions/${id}/retry`).send({})).status).toBe(404);
    expect((await ctx.alice.get(`/api/extractions/${id}/events`)).status).toBe(404);
    expect(((await ctx.alice.get('/api/extractions/pending')).body as PendingBody).data.tasks).toEqual([]);
  });

  it.each(['other user', 'unknown', 'expired', 'LINK task'] as const)('is 404 for an %s', async (kind) => {
    const aliceId = await userIdOf(aliceClaims.email);
    const bobId = await userIdOf(bobClaims.email);
    let id: string;
    if (kind === 'other user') id = await seedTask(bobId);
    else if (kind === 'unknown') id = new mongoose.Types.ObjectId().toString();
    else if (kind === 'expired') id = await seedTask(aliceId, { expiresAt: new Date(clock.getTime() - 1000) });
    else id = await seedTask(aliceId, { origin: 'LINK', sourceUrl: PAGE_URL });

    const res = await ctx.alice.post(`/api/extractions/${id}/dismiss`).send({});

    expect(res.status).toBe(404);
  });
});

describe('POST /api/extractions/:id/confirm: link, audience and ownership', () => {
  const reviewed = { title: 'Backend Engineer', company: 'Acme', visibility: 'PRIVATE' };

  async function completedTask(overrides: Record<string, unknown> = {}) {
    const aliceId = await userIdOf(aliceClaims.email);
    return seedTask(aliceId, {
      status: 'COMPLETED',
      stage: 'COMPLETED',
      extractedData: {
        title: 'Backend Engineer',
        company: 'Acme',
        description: null,
        applicationUrl: null,
        location: null,
        employmentType: null,
        experience: null,
        salary: null,
        internshipDuration: null,
        skills: [],
        closingDate: null,
        department: null,
        contactEmails: [],
        contactPhones: [],
        usedAi: false,
        aiModel: null,
      },
      ...overrides,
    });
  }

  it('needs sourceUrl in the body when the task has none, and stores it on the job', async () => {
    const id = await completedTask({ sourceUrl: null, captured: captured(), audience: 'PUBLIC' });

    const missing = await ctx.alice.post(`/api/extractions/${id}/confirm`).send(reviewed);
    expect(missing.status).toBe(400);
    expect((missing.body as ErrorBody).error).toMatchObject({
      code: 'VALIDATION_ERROR',
      details: [{ path: 'sourceUrl' }],
    });
    expect(await Job.countDocuments()).toBe(0);

    const created = await ctx.alice.post(`/api/extractions/${id}/confirm`).send({ ...reviewed, sourceUrl: 'https://jobs.example.com/post' });
    expect(created.status).toBe(201);
    expect((created.body as { success: true; data: { job: { sourceUrl: string } } }).data.job.sourceUrl).toBe(
      'https://jobs.example.com/post',
    );
    expect((await ExtractionTask.findById(id).lean())?.jobId).toBeInstanceOf(mongoose.Types.ObjectId);
  });

  it('refuses sourceUrl in the body when the task already has one', async () => {
    const id = await completedTask();

    const res = await ctx.alice.post(`/api/extractions/${id}/confirm`).send({ ...reviewed, sourceUrl: 'https://jobs.example.com/post' });

    expect(res.status).toBe(400);
    expect((res.body as ErrorBody).error).toMatchObject({
      code: 'VALIDATION_ERROR',
      details: [{ path: 'sourceUrl' }],
    });
    expect(await Job.countDocuments()).toBe(0);
    expect((await ExtractionTask.findById(id).lean())?.jobId).toBeNull();
  });

  it('allows only PRIVATE when the post is LIMITED, before claiming the task', async () => {
    const id = await completedTask({ audience: 'LIMITED' });

    const res = await ctx.alice.post(`/api/extractions/${id}/confirm`).send({ ...reviewed, visibility: 'PUBLIC' });

    expect(res.status).toBe(409);
    expect((res.body as ErrorBody).error).toEqual({
      code: 'POST_NOT_PUBLIC',
      message: 'This post is not public on LinkedIn, so it can only be saved as private.',
    });
    expect(await Job.countDocuments()).toBe(0);
    expect((await ExtractionTask.findById(id).lean())?.jobId).toBeNull();

    const ok = await ctx.alice.post(`/api/extractions/${id}/confirm`).send(reviewed);
    expect(ok.status).toBe(201);
  });

  it('checks community sharing permission before claiming the task', async () => {
    const id = await completedTask();
    const communityId = new mongoose.Types.ObjectId().toString();

    const res = await ctx.alice
      .post(`/api/extractions/${id}/confirm`)
      .send({ ...reviewed, visibility: 'COMMUNITY', communityIds: [communityId] });

    expect(res.status).toBe(403);
    expect((res.body as ErrorBody).error.code).toBe('COMMUNITY_SHARING_NOT_ALLOWED');
    expect(await Job.countDocuments()).toBe(0);
    expect((await ExtractionTask.findById(id).lean())?.jobId).toBeNull();

    const ok = await ctx.alice.post(`/api/extractions/${id}/confirm`).send(reviewed);
    expect(ok.status).toBe(201);
  });

  it('is 404 for another user’s task', async () => {
    const bobId = await userIdOf(bobClaims.email);
    const id = await completedTask({ userId: bobId });

    expect((await ctx.alice.post(`/api/extractions/${id}/confirm`).send(reviewed)).status).toBe(404);
    expect(await Job.countDocuments()).toBe(0);
  });
});

describe('old task documents without the new fields', () => {
  async function insertOldTask(overrides: Record<string, unknown>): Promise<string> {
    const aliceId = await userIdOf(aliceClaims.email);
    const id = new mongoose.Types.ObjectId();
    await ExtractionTask.collection.insertOne({
      _id: id,
      userId: new mongoose.Types.ObjectId(aliceId),
      sourceUrl: POST_URL,
      finalUrl: null,
      status: 'QUEUED',
      stage: 'QUEUED',
      extractedData: null,
      errorCode: null,
      errorMessage: null,
      jobId: null,
      expiresAt: new Date(clock.getTime() + 60_000 * 60),
      createdAt: new Date(clock.getTime() - 60_000),
      updatedAt: new Date(clock.getTime() - 60_000),
      ...overrides,
    });
    return id.toString();
  }

  it('reads an old task as a LINK task with UNKNOWN audience and no captured text', async () => {
    const id = await insertOldTask({});

    const res = await ctx.alice.get(`/api/extractions/${id}`);

    expect(res.status).toBe(200);
    expect((res.body as TaskBody).data.task).toMatchObject({
      id: id.toString(),
      sourceUrl: POST_URL,
      origin: 'LINK',
      audience: 'UNKNOWN',
      captured: null,
    });
  });

  it('fails an old stuck task after five minutes and keeps it out of pending', async () => {
    const id = await insertOldTask({
      status: 'PROCESSING',
      stage: 'OPENING_PAGE',
      createdAt: new Date(clock.getTime() - 6 * 60 * 1000),
    });

    const res = await ctx.alice.get(`/api/extractions/${id}`);
    expect((res.body as TaskBody).data.task).toMatchObject({ status: 'FAILED', error: { code: 'TASK_TIMEOUT' } });
    expect(((await ctx.alice.get('/api/extractions/pending')).body as PendingBody).data.tasks).toEqual([]);
  });

  it('answers ALREADY_ADDED for an old task that was saved as a job', async () => {
    const id = await insertOldTask({ sourceUrl: JOB_URL, status: 'COMPLETED', jobId: new mongoose.Types.ObjectId() });

    const res = await sendBatch(ctx.alice, [batchPost('job', { kind: 'JOB', sourceUrl: JOB_URL, text: 'Text' })]);

    expect(resultsOf(res)[0]).toMatchObject({ outcome: 'ALREADY_ADDED', taskId: id });
  });
});
