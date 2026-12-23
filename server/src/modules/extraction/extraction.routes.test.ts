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
import { ExtractionTask } from './extraction.model.js';
import type { ExtractionQueue } from './extraction.service.js';

type Agent = ReturnType<typeof request.agent>;

interface ErrorBody {
  success: false;
  error: { code: string; message: string; details?: unknown };
}
interface TaskBody {
  success: true;
  data: { task: Record<string, unknown> & { id: string; status: string; sourceUrl: string } };
}
interface JobBody {
  success: true;
  data: { job: Record<string, unknown> & { id: string } };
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

const JOB_URL = 'https://example.com/careers/backend-engineer';

let enqueued: string[];
let queue: ExtractionQueue;

function fakeQueue(): ExtractionQueue {
  return {
    enqueue: vi.fn((taskId: string) => {
      enqueued.push(taskId);
      return Promise.resolve();
    }),
  };
}

interface Harness {
  app: ReturnType<typeof createApp>;
  alice: Agent;
  bob: Agent;
}

async function harness(extraction: Parameters<typeof createApp>[0] = {}): Promise<Harness> {
  const app = createApp({
    extraction: { queue, encryptionSecret: TEST_ENCRYPTION_SECRET, ...(extraction?.extraction ?? {}) },
  });
  // createApp() installs the real Google strategy; swap the fake back in before signing in.
  registerFakeGoogleStrategy();
  const agents = { alice: await loginAgent(app, aliceClaims), bob: await loginAgent(app, bobClaims) };
  await Promise.all([aliceClaims, bobClaims].map(({ email }) => saveTestKeyFor(email)));
  return { app, ...agents };
}

async function submit(agent: Agent, url: string = JOB_URL): Promise<request.Response> {
  return agent.post('/api/extractions').send({ url });
}

async function submitOk(agent: Agent, url: string = JOB_URL): Promise<string> {
  const res = await submit(agent, url);
  expect([200, 202]).toContain(res.status);
  return (res.body as TaskBody).data.task.id;
}

const extracted = {
  title: 'Backend Engineer',
  company: 'Acme',
  description: 'Build APIs',
  applicationUrl: null,
  location: 'Remote',
  employmentType: null,
  experience: null,
  salary: null,
  internshipDuration: null,
  skills: ['Node.js'],
  closingDate: null,
  department: null,
  contactEmails: [],
  contactPhones: [],
  usedAi: false,
  aiModel: null,
};

/** Stands in for the worker: marks a task finished. */
async function complete(taskId: string): Promise<void> {
  await ExtractionTask.updateOne(
    { _id: taskId },
    { $set: { status: 'COMPLETED', stage: 'COMPLETED', extractedData: extracted } },
  );
}

const reviewed = { title: 'Backend Engineer', company: 'Acme', visibility: 'PRIVATE' };

let ctx: Harness;
let alice: Agent;
let bob: Agent;

beforeAll(async () => {
  await startTestDatabase();
  await Promise.all([User.init(), Job.init(), ExtractionTask.init(), AiKey.init()]);
});
afterAll(stopTestDatabase);
beforeEach(async () => {
  await clearTestDatabase();
  enqueued = [];
  queue = fakeQueue();
  ctx = await harness();
  alice = ctx.alice;
  bob = ctx.bob;
});

describe('authentication', () => {
  it.each([
    ['post', '/api/extractions'],
    ['get', '/api/extractions/665f1c2e9b1e8a0012340001'],
    ['post', '/api/extractions/665f1c2e9b1e8a0012340001/confirm'],
  ] as const)('requires a session for %s %s', async (method, path) => {
    const res = await request(ctx.app)[method](path).send({});

    expect(res.status).toBe(401);
    expect((res.body as ErrorBody).error.code).toBe('UNAUTHORIZED');
  });
});

describe('POST /api/extractions', () => {
  it('creates a QUEUED task, queues only its id and answers 202 without exposing the user', async () => {
    const res = await submit(alice, `${JOB_URL}#section`);

    expect(res.status).toBe(202);
    const { task } = (res.body as TaskBody).data;
    expect(task).toMatchObject({
      status: 'QUEUED',
      stage: 'QUEUED',
      sourceUrl: JOB_URL, // canonical form, fragment dropped
      finalUrl: null,
      extractedData: null,
      error: null,
      jobId: null,
    });
    expect(JSON.stringify(res.body)).not.toContain('userId');
    expect(enqueued).toEqual([task.id]);

    const stored = await ExtractionTask.findById(task.id);
    expect(stored?.userId).toBeInstanceOf(mongoose.Types.ObjectId);
    expect(new Date(task.expiresAt as string).getTime() - Date.now()).toBeGreaterThan(23.9 * 3600 * 1000);
  });

  it('never creates a Job', async () => {
    await submitOk(alice);

    expect(await Job.countDocuments()).toBe(0);
  });

  it.each([
    ['an unknown field', { url: JOB_URL, userId: 'x' }],
    ['a missing url', {}],
    ['a non-string url', { url: 5 }],
    ['an empty url', { url: '   ' }],
    ['an over-long url', { url: `https://example.com/${'a'.repeat(2100)}` }],
  ])('rejects %s with 400 VALIDATION_ERROR', async (_label, body) => {
    const res = await alice.post('/api/extractions').send(body);

    expect(res.status).toBe(400);
    expect((res.body as ErrorBody).error.code).toBe('VALIDATION_ERROR');
    expect(await ExtractionTask.countDocuments()).toBe(0);
  });

  it('rejects a malformed URL with 400 VALIDATION_ERROR', async () => {
    const res = await submit(alice, 'not a url');

    expect(res.status).toBe(400);
    expect((res.body as ErrorBody).error).toMatchObject({
      code: 'VALIDATION_ERROR',
      details: [{ path: 'url' }],
    });
  });

  it.each([
    'http://localhost/jobs',
    'http://127.0.0.1/jobs',
    'http://169.254.169.254/latest/meta-data/',
    'http://[::1]/',
    'http://2130706433/',
    'http://intranet/jobs',
    'ftp://example.com/jobs',
    'file:///etc/passwd',
    'https://user:pass@example.com/jobs',
    'https://example.com:8080/jobs',
  ])('rejects %s with 400 URL_NOT_ALLOWED and queues nothing', async (url) => {
    const res = await submit(alice, url);

    expect(res.status).toBe(400);
    expect((res.body as ErrorBody).error.code).toBe('URL_NOT_ALLOWED');
    expect(await ExtractionTask.countDocuments()).toBe(0);
    expect(enqueued).toHaveLength(0);
  });

  it.each([
    'https://www.linkedin.com/jobs/view/4500977840/',
    'https://in.linkedin.com/jobs/view/1',
    'https://lnkd.in/abc123',
  ])('refuses %s with 422 SITE_RESTRICTED: no task, no queue entry, manual entry offered', async (url) => {
    const res = await submit(alice, url);

    expect(res.status).toBe(422);
    const { error } = res.body as ErrorBody;
    expect(error.code).toBe('SITE_RESTRICTED');
    expect(error.message).toBe("This website can't be read. Enter the job details yourself and post it.");
    expect(error.details).toEqual({ manualEntry: true });
    expect(await ExtractionTask.countDocuments()).toBe(0);
    expect(enqueued).toHaveLength(0);
  });

  it('accepts LinkedIn job pages when allowed, storing the canonical URL, and still refuses other LinkedIn pages', async () => {
    const custom = await harness({ extraction: { allowLinkedIn: true } });

    const res = await submit(custom.alice, 'https://in.linkedin.com/jobs/view/intern-at-acme-4500977840?trk=x');
    const again = await submit(custom.alice, 'https://www.linkedin.com/jobs/view/4500977840/');
    const profile = await submit(custom.alice, 'https://www.linkedin.com/in/jane');

    expect(res.status).toBe(202);
    expect((res.body as TaskBody).data.task.sourceUrl).toBe('https://www.linkedin.com/jobs/view/4500977840');
    expect(again.status).toBe(200);
    expect(profile.status).toBe(422);
    expect(enqueued).toHaveLength(1);
  });

  it('refuses domains added through configuration as well', async () => {
    const custom = await harness({ extraction: { extraRestrictedDomains: ['blocked.example'] } });

    const res = await submit(custom.alice, 'https://jobs.blocked.example/1');

    expect(res.status).toBe(422);
    expect((res.body as ErrorBody).error.code).toBe('SITE_RESTRICTED');
  });

  it('still lets a user save a LinkedIn job manually through the Jobs API', async () => {
    const linkedinUrl = 'https://www.linkedin.com/jobs/view/4500977840/';
    expect((await submit(alice, linkedinUrl)).status).toBe(422);

    const res = await alice
      .post('/api/jobs')
      .send({ title: 'Intern', company: 'Acme', sourceUrl: linkedinUrl, visibility: 'PRIVATE' });

    expect(res.status).toBe(201);
    expect((res.body as JobBody).data.job.sourceUrl).toBe(linkedinUrl);
  });

  it('returns the existing unfinished task for the same URL instead of creating another (200)', async () => {
    const first = await submit(alice);
    const second = await submit(alice, `${JOB_URL}#other-fragment`);

    expect(first.status).toBe(202);
    expect(second.status).toBe(200);
    expect((second.body as TaskBody).data.task.id).toBe((first.body as TaskBody).data.task.id);
    expect(await ExtractionTask.countDocuments()).toBe(1);
    expect(enqueued).toHaveLength(1);
  });

  it('does not share tasks between users', async () => {
    const aliceTask = await submitOk(alice);
    const bobRes = await submit(bob);

    expect(bobRes.status).toBe(202);
    expect((bobRes.body as TaskBody).data.task.id).not.toBe(aliceTask);
  });

  it('starts a new task once the earlier one for the URL has finished', async () => {
    const first = await submitOk(alice);
    await complete(first);

    const res = await submit(alice);

    expect(res.status).toBe(202);
    expect((res.body as TaskBody).data.task.id).not.toBe(first);
  });

  it('limits unfinished tasks per user with 429 and frees a slot when one finishes', async () => {
    const limited = await harness({ extraction: { limits: { maxActivePerUser: 2, maxTasksPerUserPerDay: 20 } } });
    const first = await submitOk(limited.alice, 'https://example.com/jobs/1');
    await submitOk(limited.alice, 'https://example.com/jobs/2');

    const blocked = await submit(limited.alice, 'https://example.com/jobs/3');
    expect(blocked.status).toBe(429);
    expect((blocked.body as ErrorBody).error.code).toBe('EXTRACTION_LIMIT_REACHED');
    expect((await submit(limited.bob, 'https://example.com/jobs/3')).status).toBe(202); // per user

    await complete(first);
    expect((await submit(limited.alice, 'https://example.com/jobs/3')).status).toBe(202);
  });

  it('limits the tasks a user may create in 24 hours, counting expired ones and freeing the slot after 24 hours', async () => {
    const limited = await harness({ extraction: { limits: { maxActivePerUser: 10, maxTasksPerUserPerDay: 3 } } });
    const ids: string[] = [];
    for (const n of [1, 2, 3]) {
      ids.push(await submitOk(limited.alice, `https://example.com/jobs/${n}`));
    }
    await Promise.all(ids.map((id) => complete(id)));

    const blocked = await submit(limited.alice, 'https://example.com/jobs/4');
    expect(blocked.status).toBe(429);
    expect((blocked.body as ErrorBody).error.code).toBe('EXTRACTION_LIMIT_REACHED');

    // Expiry no longer frees the daily slot: only tasks older than 24 hours leave the count.
    await ExtractionTask.updateOne({ _id: ids[0] }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await submit(limited.alice, 'https://example.com/jobs/4')).status).toBe(429);

    await ExtractionTask.updateOne(
      { _id: ids[0] },
      { $set: { createdAt: new Date(Date.now() - 25 * 60 * 60 * 1000) } },
      { overwriteImmutable: true },
    );
    expect((await submit(limited.alice, 'https://example.com/jobs/4')).status).toBe(202);
  });

  it('does not count a task that has been stuck for minutes, and reports it as timed out', async () => {
    const limited = await harness({ extraction: { limits: { maxActivePerUser: 1, maxTasksPerUserPerDay: 20 } } });
    const stuck = await submitOk(limited.alice, 'https://example.com/jobs/1');
    await ExtractionTask.updateOne(
      { _id: stuck },
      { $set: { createdAt: new Date(Date.now() - 10 * 60 * 1000) } },
      { overwriteImmutable: true },
    );

    expect((await submit(limited.alice, 'https://example.com/jobs/2')).status).toBe(202);

    const stored = await ExtractionTask.findById(stuck);
    expect(stored).toMatchObject({ status: 'FAILED', stage: 'FAILED', errorCode: 'TASK_TIMEOUT' });
  });

  it('answers 503 and creates nothing when no queue is configured', async () => {
    const without = await harness({ extraction: { queue: null } });

    const res = await submit(without.alice);

    expect(res.status).toBe(503);
    expect((res.body as ErrorBody).error.code).toBe('EXTRACTION_UNAVAILABLE');
    expect(await ExtractionTask.countDocuments()).toBe(0);
  });

  it('marks the task FAILED and answers 503 when queueing fails, without leaking the error', async () => {
    const failing: ExtractionQueue = {
      enqueue: () => Promise.reject(new Error('connect ECONNREFUSED redis://:s3cret-pass@redis.internal:6379')),
    };
    const broken = await harness({ extraction: { queue: failing } });

    const res = await submit(broken.alice);

    expect(res.status).toBe(503);
    expect((res.body as ErrorBody).error.code).toBe('EXTRACTION_UNAVAILABLE');
    expect(JSON.stringify(res.body)).not.toContain('s3cret-pass');
    const stored = await ExtractionTask.findOne();
    expect(stored).toMatchObject({ status: 'FAILED', stage: 'FAILED', errorCode: 'QUEUE_UNAVAILABLE' });
    expect(stored?.errorMessage).not.toContain('s3cret-pass');
  });
});

describe('POST /api/extractions without a working Gemini key', () => {
  const NEEDS_KEY = 'Reading links needs a working Gemini key. Add one, or enter the details yourself.';

  it.each<[string, () => Promise<unknown>]>([
    ['no key', () => AiKey.deleteMany({})],
    ['a key that Google refused', () => saveTestKeyFor('alice@example.com', 'REJECTED')],
    ['a key that cannot be decrypted', () => AiKey.updateMany({}, { $set: { authTag: 'AAAAAAAAAAAAAAAAAAAAAA==' } })],
  ])('is 409 AI_KEY_REQUIRED for a user with %s: no task, nothing queued', async (_label, arrange) => {
    await arrange();

    const res = await submit(alice);

    expect(res.status).toBe(409);
    expect((res.body as ErrorBody).error).toEqual({ code: 'AI_KEY_REQUIRED', message: NEEDS_KEY });
    expect(await ExtractionTask.countDocuments()).toBe(0);
    expect(enqueued).toHaveLength(0);
  });

  it('depends on the key of the caller, not on that of somebody else', async () => {
    await saveTestKeyFor('alice@example.com', 'REJECTED');

    expect((await submit(alice)).status).toBe(409);
    expect((await submit(bob)).status).toBe(202);
  });

  it('checks the address first', async () => {
    await AiKey.deleteMany({});

    expect((await submit(alice, 'https://www.linkedin.com/jobs/view/4500977840/')).status).toBe(422);
    expect((await submit(alice, 'http://127.0.0.1/jobs')).status).toBe(400);
  });

  it('answers 503 on a server that cannot store keys', async () => {
    const off = await harness({ extraction: { encryptionSecret: null } });

    const res = await submit(off.alice);

    expect(res.status).toBe(503);
    expect((res.body as ErrorBody).error).toEqual({
      code: 'EXTRACTION_UNAVAILABLE',
      message: 'Reading links is not available right now. Try again later, or enter the details yourself.',
    });
    expect(await ExtractionTask.countDocuments()).toBe(0);
    expect(enqueued).toHaveLength(0);
  });

  it('still lets the user open and confirm a task that was already read', async () => {
    const id = await submitOk(alice);
    await complete(id);
    await AiKey.deleteMany({});

    expect((await alice.get(`/api/extractions/${id}`)).status).toBe(200);
    expect((await alice.post(`/api/extractions/${id}/confirm`).send(reviewed)).status).toBe(201);
  });
});

describe('GET /api/extractions/:id', () => {
  it('returns the caller\'s task', async () => {
    const id = await submitOk(alice);

    const res = await alice.get(`/api/extractions/${id}`);

    expect(res.status).toBe(200);
    expect((res.body as TaskBody).data.task).toMatchObject({ id, status: 'QUEUED', sourceUrl: JOB_URL });
  });

  it('returns the extracted draft once completed, with missing values null', async () => {
    const id = await submitOk(alice);
    await complete(id);

    const { task } = ((await alice.get(`/api/extractions/${id}`)).body as TaskBody).data;

    expect(task).toMatchObject({ status: 'COMPLETED', stage: 'COMPLETED', error: null });
    expect(task.extractedData).toMatchObject({ title: 'Backend Engineer', salary: null, department: null, usedAi: false });
  });

  it('still reads a task stored before department and contacts were added', async () => {
    const id = await submitOk(alice);
    const withoutDepartment: Record<string, unknown> = { ...extracted };
    delete withoutDepartment.department;
    delete withoutDepartment.contactEmails;
    delete withoutDepartment.contactPhones;
    await ExtractionTask.updateOne(
      { _id: id },
      { $set: { status: 'COMPLETED', stage: 'COMPLETED', extractedData: withoutDepartment } },
    );

    const res = await alice.get(`/api/extractions/${id}`);

    expect(res.status).toBe(200);
    const { task } = (res.body as TaskBody).data;
    expect(task.status).toBe('COMPLETED');
    expect(task.extractedData).toMatchObject({ title: 'Backend Engineer', company: 'Acme' });
    expect(task.extractedData).not.toHaveProperty('department');
    expect(task.extractedData).not.toHaveProperty('contactEmails');
    expect(task.extractedData).not.toHaveProperty('contactPhones');
  });

  it('returns the failure as a code and a safe message', async () => {
    const id = await submitOk(alice);
    await ExtractionTask.updateOne(
      { _id: id },
      { $set: { status: 'FAILED', stage: 'FAILED', errorCode: 'SITE_RESTRICTED', errorMessage: 'Fixed safe text.' } },
    );

    const { task } = ((await alice.get(`/api/extractions/${id}`)).body as TaskBody).data;

    expect(task.error).toEqual({ code: 'SITE_RESTRICTED', message: 'Fixed safe text.' });
  });

  it("is 404 for someone else's task, an unknown id, and 400 for a malformed id", async () => {
    const id = await submitOk(alice);

    expect((await bob.get(`/api/extractions/${id}`)).status).toBe(404);
    expect((await alice.get(`/api/extractions/${new mongoose.Types.ObjectId().toString()}`)).status).toBe(404);
    const malformed = await alice.get('/api/extractions/not-an-id');
    expect(malformed.status).toBe(400);
    expect((malformed.body as ErrorBody).error.code).toBe('VALIDATION_ERROR');
  });

  it('treats an expired task as missing even though MongoDB has not deleted it yet', async () => {
    const id = await submitOk(alice);
    await complete(id);
    await ExtractionTask.updateOne({ _id: id }, { $set: { expiresAt: new Date(Date.now() - 1000) } });

    expect(await ExtractionTask.countDocuments({ _id: id })).toBe(1);
    expect((await alice.get(`/api/extractions/${id}`)).status).toBe(404);
  });

  it('reports a task that never finished as FAILED TASK_TIMEOUT and keeps that', async () => {
    const id = await submitOk(alice);
    await ExtractionTask.updateOne(
      { _id: id },
      { $set: { status: 'PROCESSING', stage: 'OPENING_PAGE', createdAt: new Date(Date.now() - 6 * 60 * 1000) } },
      { overwriteImmutable: true },
    );

    const { task } = ((await alice.get(`/api/extractions/${id}`)).body as TaskBody).data;

    expect(task).toMatchObject({ status: 'FAILED', stage: 'FAILED' });
    expect(task.error).toMatchObject({ code: 'TASK_TIMEOUT' });
    expect(((await alice.get(`/api/extractions/${id}`)).body as TaskBody).data.task.status).toBe('FAILED');
  });

  it('does not touch a task that is still within the allowed time', async () => {
    const id = await submitOk(alice);
    await ExtractionTask.updateOne({ _id: id }, { $set: { status: 'PROCESSING', stage: 'OPENING_PAGE' } });

    const { task } = ((await alice.get(`/api/extractions/${id}`)).body as TaskBody).data;

    expect(task).toMatchObject({ status: 'PROCESSING', stage: 'OPENING_PAGE', error: null });
  });
});

describe('POST /api/extractions/:id/confirm', () => {
  async function completedTask(agent: Agent = alice): Promise<string> {
    const id = await submitOk(agent);
    await complete(id);
    return id;
  }

  it('creates the Job only now, from the reviewed data, with the task URL and the chosen visibility', async () => {
    const id = await completedTask();
    expect(await Job.countDocuments()).toBe(0); // finishing extraction creates nothing

    const res = await alice
      .post(`/api/extractions/${id}/confirm`)
      .send({ ...reviewed, visibility: 'PUBLIC', location: 'Remote', skills: ['Node.js'] });

    expect(res.status).toBe(201);
    const { job } = (res.body as JobBody).data;
    expect(job).toMatchObject({
      title: 'Backend Engineer',
      company: 'Acme',
      sourceUrl: JOB_URL,
      visibility: 'PUBLIC',
      location: 'Remote',
      department: null,
      isOwner: true,
    });
    expect(await Job.countDocuments()).toBe(1);
    const stored = await ExtractionTask.findById(id);
    expect(stored?.jobId?.toString()).toBe(job.id);
    expect(((await alice.get(`/api/extractions/${id}`)).body as TaskBody).data.task.jobId).toBe(job.id);
  });

  it('saves reviewed contacts on confirm, defaulting them to empty lists', async () => {
    const withContacts = await completedTask();
    const created = await alice.post(`/api/extractions/${withContacts}/confirm`).send({
      ...reviewed,
      contactEmails: [' HR@Acme.example '],
      contactPhones: [' +91 98765  43210 '],
    });

    expect(created.status).toBe(201);
    expect((created.body as JobBody).data.job).toMatchObject({
      contactEmails: ['hr@acme.example'],
      contactPhones: ['+91 98765 43210'],
    });

    const without = await completedTask();
    const plain = await alice.post(`/api/extractions/${without}/confirm`).send(reviewed);
    expect(plain.status).toBe(201);
    expect((plain.body as JobBody).data.job).toMatchObject({ contactEmails: [], contactPhones: [] });
  });

  it('requires visibility explicitly: there is no default', async () => {
    const id = await completedTask();

    const res = await alice.post(`/api/extractions/${id}/confirm`).send({ title: 'Backend Engineer', company: 'Acme' });

    expect(res.status).toBe(400);
    expect((res.body as ErrorBody).error).toMatchObject({
      code: 'VALIDATION_ERROR',
      details: [{ path: 'visibility' }],
    });
    expect(await Job.countDocuments()).toBe(0);
  });

  it('saves the reviewed department and rejects an unknown one', async () => {
    const withDepartment = await completedTask();
    const res = await alice
      .post(`/api/extractions/${withDepartment}/confirm`)
      .send({ ...reviewed, department: 'DATA_AI' });

    expect(res.status).toBe(201);
    expect((res.body as JobBody).data.job.department).toBe('DATA_AI');
    expect((await Job.findById((res.body as JobBody).data.job.id))?.department).toBe('DATA_AI');

    const invalid = await completedTask();
    const bad = await alice
      .post(`/api/extractions/${invalid}/confirm`)
      .send({ ...reviewed, department: 'ENGINEERING' });

    expect(bad.status).toBe(400);
    expect(await Job.countDocuments({ title: 'Backend Engineer' })).toBe(1);
  });

  it('confirms a task stored before department existed without a department', async () => {
    const id = await submitOk(alice);
    const withoutDepartment: Record<string, unknown> = { ...extracted };
    delete withoutDepartment.department;
    await ExtractionTask.updateOne(
      { _id: id },
      { $set: { status: 'COMPLETED', stage: 'COMPLETED', extractedData: withoutDepartment } },
    );

    const res = await alice.post(`/api/extractions/${id}/confirm`).send(reviewed);

    expect(res.status).toBe(201);
    expect((res.body as JobBody).data.job.department).toBeNull();
  });

  it.each([
    ['sourceUrl', { sourceUrl: 'https://evil.example/' }],
    ['createdBy', { createdBy: new mongoose.Types.ObjectId().toString() }],
    ['jobId', { jobId: new mongoose.Types.ObjectId().toString() }],
  ])('refuses a client-supplied %s', async (_name, extra) => {
    const id = await completedTask();

    const res = await alice.post(`/api/extractions/${id}/confirm`).send({ ...reviewed, ...extra });

    expect(res.status).toBe(400);
    expect(await Job.countDocuments()).toBe(0);
  });

  it.each([
    ['without a title', { company: 'Acme', visibility: 'PRIVATE' }],
    ['without a company', { title: 'Backend Engineer', visibility: 'PRIVATE' }],
    ['with an invalid visibility', { ...reviewed, visibility: 'FRIENDS' }],
    ['with an unknown department', { ...reviewed, department: 'ENGINEERING' }],
    ['for a community without naming one', { ...reviewed, visibility: 'COMMUNITY' }],
  ])('rejects a confirmation %s', async (_label, body) => {
    const id = await completedTask();

    const res = await alice.post(`/api/extractions/${id}/confirm`).send(body);

    expect(res.status).toBe(400);
    expect(await Job.countDocuments()).toBe(0);
  });

  it.each(['QUEUED', 'PROCESSING', 'FAILED'] as const)('is 409 while the task is %s', async (status) => {
    const id = await submitOk(alice);
    await ExtractionTask.updateOne({ _id: id }, { $set: { status } });

    const res = await alice.post(`/api/extractions/${id}/confirm`).send(reviewed);

    expect(res.status).toBe(409);
    expect((res.body as ErrorBody).error.code).toBe('EXTRACTION_NOT_COMPLETED');
    expect(await Job.countDocuments()).toBe(0);
  });

  it("is 404 for someone else's task, an unknown id and an expired task", async () => {
    const id = await completedTask();
    const expired = await completedTask();
    await ExtractionTask.updateOne({ _id: expired }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    const missing = new mongoose.Types.ObjectId().toString();

    expect((await bob.post(`/api/extractions/${id}/confirm`).send(reviewed)).status).toBe(404);
    expect((await alice.post(`/api/extractions/${missing}/confirm`).send(reviewed)).status).toBe(404);
    expect((await alice.post(`/api/extractions/${expired}/confirm`).send(reviewed)).status).toBe(404);
    expect(await Job.countDocuments()).toBe(0);
  });

  it('is idempotent: confirming again returns the same job and creates nothing new', async () => {
    const id = await completedTask();
    const first = await alice.post(`/api/extractions/${id}/confirm`).send(reviewed);

    const second = await alice.post(`/api/extractions/${id}/confirm`).send({ ...reviewed, title: 'Changed later' });

    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect((second.body as JobBody).data.job.id).toBe((first.body as JobBody).data.job.id);
    expect((second.body as JobBody).data.job.title).toBe('Backend Engineer'); // the first confirmation stands
    expect(await Job.countDocuments()).toBe(1);
  });

  it('creates exactly one job when confirmed several times at once', async () => {
    const id = await completedTask();

    const responses = await Promise.all(
      Array.from({ length: 6 }, () => alice.post(`/api/extractions/${id}/confirm`).send(reviewed)),
    );

    expect(await Job.countDocuments()).toBe(1);
    const ids = new Set(responses.map((res) => (res.body as JobBody).data.job.id));
    expect(ids.size).toBe(1);
    expect(responses.filter((res) => res.status === 201)).toHaveLength(1);
    expect(responses.every((res) => res.status === 201 || res.status === 200)).toBe(true);
  });

  it('finishes the job after an interruption: the task is claimed but the job was never written', async () => {
    const id = await completedTask();
    const claimedId = new mongoose.Types.ObjectId();
    await ExtractionTask.updateOne({ _id: id }, { $set: { jobId: claimedId } });

    const res = await alice.post(`/api/extractions/${id}/confirm`).send(reviewed);

    expect(res.status).toBe(201);
    expect((res.body as JobBody).data.job.id).toBe(claimedId.toString());
    expect(await Job.countDocuments()).toBe(1);
  });

  it('is 409 EXTRACTION_ALREADY_CONFIRMED when the confirmed job has since been deleted', async () => {
    const id = await completedTask();
    const created = await alice.post(`/api/extractions/${id}/confirm`).send(reviewed);
    await alice.delete(`/api/jobs/${(created.body as JobBody).data.job.id}`);

    const res = await alice.post(`/api/extractions/${id}/confirm`).send(reviewed);

    expect(res.status).toBe(409);
    expect((res.body as ErrorBody).error.code).toBe('EXTRACTION_ALREADY_CONFIRMED');
    expect(await Job.countDocuments()).toBe(1); // the soft-deleted one; no second job
  });
});
