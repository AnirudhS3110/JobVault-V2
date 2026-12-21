import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import { Application } from '../modules/applications/application.model.js';
import { User } from '../modules/auth/user.model.js';
import { ExtractionTask } from '../modules/extraction/extraction.model.js';
import type { ExtractionQueue } from '../modules/extraction/extraction.service.js';
import { Job } from '../modules/jobs/job.model.js';
import { saveTestKey, TEST_ENCRYPTION_SECRET } from '../test/ai-key.js';
import { callbackPath, loginAgent, registerFakeGoogleStrategy, type TestGoogleClaims } from '../test/auth.js';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from '../test/database.js';

// Security tests for docs/TEST_PLAN.md Phase 2 (2.1-2.3, 2.6-2.10, 2.16). They run through the real
// app with the fake Google strategy and an in-memory MongoDB, and only add what the module route
// tests do not already cover: see docs/TEST_RESULTS.md, Phase 2, for the mapping.

type Agent = ReturnType<typeof request.agent>;
type Method = 'get' | 'post' | 'patch' | 'delete';

interface ErrorBody {
  success: false;
  error: { code: string; message: string; details?: unknown };
}
interface IdBody {
  data: { job?: { id: string }; application?: { id: string }; task?: { id: string } };
}
interface ListBody {
  data: { jobs?: { id: string }[]; applications?: { id: string }[] };
}

const aliceClaims: TestGoogleClaims = { sub: 'google-alice', email: 'alice@example.com', email_verified: true, name: 'Alice' };
const bobClaims: TestGoogleClaims = { sub: 'google-bob', email: 'bob@example.com', email_verified: true, name: 'Bob' };

const SOME_ID = '665f1c2e9b1e8a0012345678';
const INVITE_CODE = 'a'.repeat(22);
const TOKEN = 'zzprivatetoken';
const JOB_URL = 'https://example.com/careers/backend-engineer';
const publicJob = { title: 'Open role', company: 'Acme', sourceUrl: 'https://example.com/jobs/1', visibility: 'PUBLIC' };

let app: ReturnType<typeof createApp>;
let alice: Agent;
let bob: Agent;
let aliceId: string;
let bobId: string;
let enqueued: string[];

/** Every response seen by a test that calls note(); the last describe scans them for secrets. */
const seen: string[] = [];
function note(res: request.Response): request.Response {
  seen.push(JSON.stringify({ status: res.status, headers: res.headers, text: res.text }));
  return res;
}

function fakeQueue(): ExtractionQueue {
  return {
    enqueue: vi.fn((taskId: string) => {
      enqueued.push(taskId);
      return Promise.resolve();
    }),
  };
}

/** A client error must come back in the standard envelope, as 4xx, with nothing from the server inside. */
function expectSafeClientError(res: request.Response): ErrorBody {
  expect(res.status).toBeGreaterThanOrEqual(400);
  expect(res.status).toBeLessThan(500);
  const body = res.body as ErrorBody;
  expect(body.success).toBe(false);
  expect(Object.keys(body).sort()).toEqual(['error', 'success']);
  expect(typeof body.error.code).toBe('string');
  expect(typeof body.error.message).toBe('string');
  expect(res.text).not.toMatch(/\n\s+at\s|node_modules|\.ts:\d+|[A-Za-z]:\\\\|"stack"/);
  return body;
}

async function createJobAs(agent: Agent, body: object): Promise<string> {
  const res = await agent.post('/api/jobs').send(body);
  expect(res.status).toBe(201);
  return (res.body as IdBody).data.job?.id ?? '';
}

async function userId(email: string): Promise<string> {
  const user = await User.findOne({ email });
  return String(user?._id);
}

async function counts(): Promise<{ jobs: number; applications: number; tasks: number }> {
  return {
    jobs: await Job.countDocuments(),
    applications: await Application.countDocuments(),
    tasks: await ExtractionTask.countDocuments(),
  };
}

beforeAll(async () => {
  await startTestDatabase();
  await Promise.all([User.init(), Job.init(), Application.init(), ExtractionTask.init()]);
  app = createApp({ extraction: { queue: fakeQueue(), encryptionSecret: TEST_ENCRYPTION_SECRET } });
  registerFakeGoogleStrategy();
});
afterAll(stopTestDatabase);
beforeEach(async () => {
  await clearTestDatabase();
  enqueued = [];
  alice = await loginAgent(app, aliceClaims);
  bob = await loginAgent(app, bobClaims);
  aliceId = await userId('alice@example.com');
  bobId = await userId('bob@example.com');
  await Promise.all([saveTestKey(aliceId), saveTestKey(bobId)]);
});

// --- 2.1 ---------------------------------------------------------------------------------------

const PROTECTED: readonly (readonly [Method, string])[] = [
  ['get', '/api/auth/me'],
  ['post', '/api/jobs'],
  ['get', '/api/jobs'],
  ['get', '/api/jobs/mine'],
  ['get', `/api/jobs/${SOME_ID}`],
  ['patch', `/api/jobs/${SOME_ID}`],
  ['delete', `/api/jobs/${SOME_ID}`],
  ['post', '/api/applications'],
  ['get', '/api/applications'],
  ['get', `/api/applications/${SOME_ID}`],
  ['patch', `/api/applications/${SOME_ID}`],
  ['delete', `/api/applications/${SOME_ID}`],
  ['post', '/api/extractions'],
  ['get', `/api/extractions/${SOME_ID}`],
  ['post', `/api/extractions/${SOME_ID}/confirm`],
  ['get', '/api/dashboard'],
  ['post', '/api/communities'],
  ['get', '/api/communities'],
  ['get', `/api/communities/invites/${INVITE_CODE}`],
  ['post', `/api/communities/invites/${INVITE_CODE}/requests`],
  ['get', `/api/communities/${SOME_ID}`],
  ['patch', `/api/communities/${SOME_ID}`],
  ['delete', `/api/communities/${SOME_ID}`],
  ['post', `/api/communities/${SOME_ID}/invite-code`],
  ['post', `/api/communities/${SOME_ID}/admin`],
  ['get', `/api/communities/${SOME_ID}/requests`],
  ['post', `/api/communities/${SOME_ID}/requests/${SOME_ID}/approve`],
  ['delete', `/api/communities/${SOME_ID}/requests/${SOME_ID}`],
  ['get', `/api/communities/${SOME_ID}/jobs`],
  ['delete', `/api/communities/${SOME_ID}/jobs/${SOME_ID}`],
  ['get', `/api/communities/${SOME_ID}/members`],
  ['delete', `/api/communities/${SOME_ID}/members/me`],
  ['patch', `/api/communities/${SOME_ID}/members/${SOME_ID}`],
  ['delete', `/api/communities/${SOME_ID}/members/${SOME_ID}`],
];

const WOULD_BE_VALID_BODY = {
  ...publicJob,
  jobId: SOME_ID,
  url: JOB_URL,
  status: 'APPLIED',
  notes: 'x',
};

describe('2.1 every protected endpoint refuses a request without a session', () => {
  it.each(PROTECTED)('%s %s returns 401 UNAUTHORIZED in the standard envelope', async (method, path) => {
    const res = note(await request(app)[method](path).send(WOULD_BE_VALID_BODY));

    expect(res.status).toBe(401);
    const body = res.body as ErrorBody;
    expect(body.success).toBe(false);
    expect(body.error.code).toBe('UNAUTHORIZED');
    expect(Object.keys(body.error).sort()).toEqual(['code', 'message']);
    expect(res.text).not.toMatch(/\n\s+at\s|node_modules|"stack"/);
  });

  it('creates nothing when the same requests carry a would-be valid body', async () => {
    for (const [method, path] of PROTECTED) {
      await request(app)[method](path).send(WOULD_BE_VALID_BODY);
    }

    expect(await counts()).toEqual({ jobs: 0, applications: 0, tasks: 0 });
  });

  it.each([
    ['an unsigned value', 'jobvault.sid=forged-session-id'],
    ['a badly signed value', 'jobvault.sid=s%3Aforged.invalidsignature'],
    ['a very long value', `jobvault.sid=${'a'.repeat(5000)}`],
  ])('treats a forged cookie (%s) as signed out', async (_label, cookie) => {
    for (const path of ['/api/auth/me', '/api/jobs', '/api/dashboard']) {
      const res = note(await request(app).get(path).set('Cookie', cookie));
      expect(res.status).toBe(401);
      expect((res.body as ErrorBody).error.code).toBe('UNAUTHORIZED');
    }
  });
});

// --- 2.2 ---------------------------------------------------------------------------------------

describe('2.2 user B cannot find user A’s private job by any route', () => {
  it('hides it from lookup by id, lists, My Contributions and every search field', async () => {
    const privateId = await createJobAs(alice, {
      title: `Secret ${TOKEN}`,
      company: `Co ${TOKEN}`,
      location: `Loc ${TOKEN}`,
      description: `Desc ${TOKEN}`,
      skills: [TOKEN],
      sourceUrl: 'https://example.com/jobs/secret',
      visibility: 'PRIVATE',
    });
    await createJobAs(alice, publicJob);

    // Sanity: the search works, so an empty result for B means something.
    const own = (await alice.get('/api/jobs/mine').query({ q: TOKEN })).body as ListBody;
    expect(own.data.jobs?.map((job) => job.id)).toEqual([privateId]);

    const byId = note(await bob.get(`/api/jobs/${privateId}`));
    expect(byId.status).toBe(404);
    expect((byId.body as ErrorBody).error.code).toBe('NOT_FOUND');

    for (const path of [
      `/api/jobs?q=${TOKEN}`,
      `/api/jobs?q=${encodeURIComponent(`Co ${TOKEN}`)}`,
      `/api/jobs/mine?q=${TOKEN}`,
      '/api/jobs/mine?visibility=PRIVATE',
      '/api/jobs?limit=50',
      '/api/jobs/mine?limit=50',
    ]) {
      const res = note(await bob.get(path));
      expect(res.status, path).toBe(200);
      expect(res.text, path).not.toContain(TOKEN);
      expect(res.text, path).not.toContain(privateId);
    }
    const explore = (await bob.get('/api/jobs')).body as ListBody;
    expect(explore.data.jobs).toHaveLength(1);
  });

  it('does not let B start tracking it, and a dashboard shows nothing of it', async () => {
    const privateId = await createJobAs(alice, { ...publicJob, visibility: 'PRIVATE' });

    const res = note(await bob.post('/api/applications').send({ jobId: privateId }));

    expect(res.status).toBe(404);
    expect(await Application.countDocuments()).toBe(0);
    const dashboard = (await bob.get('/api/dashboard')).body as { data: { counts: Record<string, number> } };
    expect(dashboard.data.counts).toEqual({ saved: 0, applications: 0, interviews: 0, jobsContributed: 0 });
  });
});

// --- 2.3 / 2.4 ---------------------------------------------------------------------------------

describe('2.3 user B’s writes against user A’s job leave it byte-for-byte unchanged', () => {
  it('rejects every edit, visibility change and delete, and the stored document is identical', async () => {
    const publicId = await createJobAs(alice, publicJob);
    const privateId = await createJobAs(alice, { ...publicJob, visibility: 'PRIVATE' });
    const beforePublic = await Job.findById(publicId).lean();
    const beforePrivate = await Job.findById(privateId).lean();

    const attempts: [Method, string, object | undefined][] = [
      ['patch', `/api/jobs/${publicId}`, { title: 'Hacked' }],
      ['patch', `/api/jobs/${publicId}`, { visibility: 'PRIVATE' }],
      ['patch', `/api/jobs/${publicId}`, { description: 'x', skills: ['x'], sourceUrl: 'https://evil.example/' }],
      ['delete', `/api/jobs/${publicId}`, undefined],
      ['delete', `/api/jobs/${publicId}?reason=FAKE_OR_MISLEADING`, undefined],
    ];
    for (const [method, path, body] of attempts) {
      const res = note(await bob[method](path).send(body));
      expect(res.status, `${method} ${path}`).toBe(403);
      expect((res.body as ErrorBody).error.code).toBe('FORBIDDEN');
    }
    for (const [method, , body] of attempts) {
      const res = note(await bob[method](`/api/jobs/${privateId}`).send(body));
      expect(res.status, `${method} on a private job`).toBe(404);
    }

    expect(await Job.findById(publicId).lean()).toEqual(beforePublic);
    expect(await Job.findById(privateId).lean()).toEqual(beforePrivate);
  });
});

describe('2.4 user B cannot read, poll or confirm user A’s extraction task, and it stays unchanged', () => {
  it('answers 404 and leaves the task and the jobs untouched', async () => {
    const created = await alice.post('/api/extractions').send({ url: JOB_URL });
    const taskId = (created.body as IdBody).data.task?.id ?? '';
    await ExtractionTask.updateOne({ _id: taskId }, { $set: { status: 'COMPLETED', stage: 'COMPLETED' } });
    const before = await ExtractionTask.findById(taskId).lean();

    const read = note(await bob.get(`/api/extractions/${taskId}`));
    const confirm = note(
      await bob.post(`/api/extractions/${taskId}/confirm`).send({ title: 'T', company: 'C', visibility: 'PUBLIC' }),
    );

    expect(read.status).toBe(404);
    expect(confirm.status).toBe(404);
    expect(await ExtractionTask.findById(taskId).lean()).toEqual(before);
    expect(await Job.countDocuments()).toBe(0);
  });
});

// --- 2.6 ---------------------------------------------------------------------------------------

const IDENTITY_FIELDS = ['userId', 'ownerId', 'createdBy'] as const;

describe('2.6 a client-supplied identity never decides ownership', () => {
  it.each(IDENTITY_FIELDS)('refuses %s in every write body (400) and changes nothing', async (field) => {
    const jobId = await createJobAs(alice, publicJob);
    const appRes = await alice.post('/api/applications').send({ jobId });
    const applicationId = (appRes.body as IdBody).data.application?.id ?? '';
    const taskRes = await alice.post('/api/extractions').send({ url: JOB_URL });
    const taskId = (taskRes.body as IdBody).data.task?.id ?? '';
    await ExtractionTask.updateOne({ _id: taskId }, { $set: { status: 'COMPLETED', stage: 'COMPLETED' } });
    const before = await counts();
    const jobBefore = await Job.findById(jobId).lean();
    const applicationBefore = await Application.findById(applicationId).lean();
    enqueued = [];
    const identity = { [field]: bobId };

    const responses = [
      await alice.post('/api/jobs').send({ ...publicJob, ...identity }),
      await alice.patch(`/api/jobs/${jobId}`).send({ title: 'Renamed', ...identity }),
      await alice.post('/api/applications').send({ jobId, ...identity }),
      await alice.patch(`/api/applications/${applicationId}`).send({ notes: 'n', ...identity }),
      await alice.post('/api/extractions').send({ url: 'https://example.com/other', ...identity }),
      await alice
        .post(`/api/extractions/${taskId}/confirm`)
        .send({ title: 'T', company: 'C', visibility: 'PRIVATE', ...identity }),
    ];

    for (const res of responses) {
      expect(note(res).status).toBe(400);
      expect((res.body as ErrorBody).error.code).toBe('VALIDATION_ERROR');
    }
    expect(await counts()).toEqual(before);
    expect(enqueued).toHaveLength(0);
    expect(await Job.findById(jobId).lean()).toEqual(jobBefore);
    expect(await Application.findById(applicationId).lean()).toEqual(applicationBefore);
  });

  it.each(IDENTITY_FIELDS)('ignores %s in query strings: B still sees only B’s own data', async (field) => {
    const jobId = await createJobAs(alice, { ...publicJob, visibility: 'PRIVATE' });
    await createJobAs(bob, { ...publicJob, title: 'Bob own', visibility: 'PRIVATE' });
    const own = await alice.post('/api/applications').send({ jobId });
    const aliceApplication = (own.body as IdBody).data.application?.id ?? '';
    const task = await alice.post('/api/extractions').send({ url: JOB_URL });
    const aliceTask = (task.body as IdBody).data.task?.id ?? '';

    for (const path of [
      `/api/jobs?${field}=${aliceId}`,
      `/api/jobs/mine?${field}=${aliceId}`,
      `/api/applications?${field}=${aliceId}`,
      `/api/dashboard?${field}=${aliceId}`,
    ]) {
      const res = note(await bob.get(path));
      expect(res.status, path).toBe(200);
      expect(res.text, path).not.toContain(jobId);
      expect(res.text, path).not.toContain(aliceApplication);
    }
    expect((await bob.get(`/api/extractions/${aliceTask}?${field}=${aliceId}`)).status).toBe(404);
    const mine = (await bob.get(`/api/jobs/mine?${field}=${aliceId}`)).body as ListBody;
    expect(mine.data.jobs).toHaveLength(1); // only Bob's own job
  });
});

// --- 2.7 ---------------------------------------------------------------------------------------

describe('2.7 operator injection', () => {
  it.each([
    ['title as an operator object', '/api/jobs', { ...publicJob, title: { $ne: null } }],
    ['company as an operator object', '/api/jobs', { ...publicJob, company: { $gt: '' } }],
    ['visibility as an operator object', '/api/jobs', { ...publicJob, visibility: { $ne: 'PUBLIC' } }],
    ['sourceUrl as a $regex object', '/api/jobs', { ...publicJob, sourceUrl: { $regex: '.*' } }],
    ['skills holding an object', '/api/jobs', { ...publicJob, skills: [{ $ne: 1 }] }],
    ['a $where key', '/api/jobs', { ...publicJob, $where: 'sleep(2000)' }],
    ['a dotted key', '/api/jobs', { ...publicJob, 'createdBy.name': 'x' }],
    ['a __proto__ key', '/api/jobs', JSON.parse('{"title":"t","company":"c","sourceUrl":"https://example.com/a","__proto__":{"admin":true}}') as object],
    ['jobId as {$ne:null}', '/api/applications', { jobId: { $ne: null } }],
    ['jobId as {$gt:""}', '/api/applications', { jobId: { $gt: '' } }],
    ['jobId as an array of operators', '/api/applications', { jobId: [{ $ne: null }] }],
    ['url as {$ne:null}', '/api/extractions', { url: { $ne: null } }],
    ['url as an array', '/api/extractions', { url: [JOB_URL] }],
  ])('POST with %s → 400 and nothing is created', async (_label, path, body) => {
    const before = await counts();

    const res = note(await alice.post(path).send(body));

    expect(res.status).toBe(400);
    expect((res.body as ErrorBody).error.code).toBe('VALIDATION_ERROR');
    expect(await counts()).toEqual(before);
    expect(enqueued).toHaveLength(0);
  });

  it('PATCH with operator values is 400 and the stored documents do not change', async () => {
    const jobId = await createJobAs(alice, publicJob);
    const application = await alice.post('/api/applications').send({ jobId });
    const applicationId = (application.body as IdBody).data.application?.id ?? '';
    const jobBefore = await Job.findById(jobId).lean();
    const applicationBefore = await Application.findById(applicationId).lean();

    for (const body of [{ title: { $ne: null } }, { visibility: { $in: ['PUBLIC'] } }, { skills: { $each: ['x'] } }]) {
      expect(note(await alice.patch(`/api/jobs/${jobId}`).send(body)).status).toBe(400);
    }
    for (const body of [{ status: { $ne: 'SAVED' } }, { notes: { $gt: '' } }, { appliedAt: { $ne: null } }]) {
      expect(note(await alice.patch(`/api/applications/${applicationId}`).send(body)).status).toBe(400);
    }

    expect(await Job.findById(jobId).lean()).toEqual(jobBefore);
    expect(await Application.findById(applicationId).lean()).toEqual(applicationBefore);
  });

  it('confirm with operator values is 400 and creates no job', async () => {
    const created = await alice.post('/api/extractions').send({ url: JOB_URL });
    const taskId = (created.body as IdBody).data.task?.id ?? '';
    await ExtractionTask.updateOne({ _id: taskId }, { $set: { status: 'COMPLETED', stage: 'COMPLETED' } });

    for (const body of [
      { title: { $ne: null }, company: 'C', visibility: 'PUBLIC' },
      { title: 'T', company: 'C', visibility: { $ne: 'x' } },
    ]) {
      expect(note(await alice.post(`/api/extractions/${taskId}/confirm`).send(body)).status).toBe(400);
    }
    expect(await Job.countDocuments()).toBe(0);
  });

  // Express 5's default "simple" query parser does not turn `q[$ne]=x` into an object: the whole
  // `q[$ne]` is just an unknown parameter name, which the API ignores (docs/API.md). So the answer
  // must be exactly what the same request without the parameter returns, i.e. operators do nothing.
  // (TEST_PLAN 2.7 expected a 400 here; the safe outcome is the same, so this is recorded as a note.)
  const BRACKET_OPERATOR_QUERIES = [
    '/api/jobs?q[$ne]=x',
    '/api/jobs?q[$regex]=.*',
    '/api/jobs?q[$where]=1',
    '/api/jobs?page[$gt]=0',
    '/api/jobs?limit[$ne]=1',
    '/api/jobs/mine?visibility[$ne]=PUBLIC',
    '/api/jobs/mine?visibility[$in][]=PRIVATE',
    '/api/jobs/mine?q[$where]=1',
    '/api/applications?status[$ne]=SAVED',
    '/api/applications?status[$in][]=SAVED',
    '/api/applications?limit[$gt]=0',
  ];

  async function seedForQueryInjection(): Promise<{ secrets: string[] }> {
    const privateId = await createJobAs(alice, { ...publicJob, title: `Secret ${TOKEN}`, visibility: 'PRIVATE' });
    const publicId = await createJobAs(alice, publicJob);
    const aliceApplication = await alice.post('/api/applications').send({ jobId: publicId });
    const aliceApplicationId = (aliceApplication.body as IdBody).data.application?.id ?? '';
    await alice.patch(`/api/applications/${aliceApplicationId}`).send({ notes: `note ${TOKEN}` });
    await bob.post('/api/applications').send({ jobId: publicId });
    return { secrets: [TOKEN, privateId, aliceApplicationId] };
  }

  it.each(BRACKET_OPERATOR_QUERIES)('GET %s has no effect: same answer as without it, nothing of A’s', async (path) => {
    const { secrets } = await seedForQueryInjection();

    const res = note(await bob.get(path));
    const baseline = await bob.get(path.split('?')[0] ?? path);

    expect(res.status).toBe(200);
    expect(res.body).toEqual(baseline.body);
    for (const secret of secrets) {
      expect(res.text).not.toContain(secret);
    }
  });

  it.each(['/api/jobs?q=a&q=b', '/api/jobs/mine?visibility=PUBLIC&visibility=PRIVATE', '/api/applications?status=SAVED&status=OFFER'])(
    'GET %s (a repeated parameter) is 400 VALIDATION_ERROR',
    async (path) => {
      await seedForQueryInjection();

      const res = note(await bob.get(path));

      expect(res.status).toBe(400);
      expect(expectSafeClientError(res).error.code).toBe('VALIDATION_ERROR');
    },
  );

  it.each(['$ne', '{"$ne":null}', '.*', '(a+)+$', '\\', '[', '%00'])(
    'a plain-text search for %s is matched literally and never errors',
    async (q) => {
      await createJobAs(alice, publicJob);

      const res = note(await bob.get('/api/jobs').query({ q }));

      expect(res.status).toBe(200);
      expect((res.body as ListBody).data.jobs).toEqual([]);
    },
  );

  it.each([
    `/api/jobs/${encodeURIComponent('{"$ne":null}')}`,
    '/api/jobs/%24ne',
    '/api/applications/%7B%22%24gt%22%3A%22%22%7D',
    '/api/extractions/%5B%24ne%5D',
    '/api/jobs/665f1c2e9b1e8a001234567',
    `/api/jobs/${'a'.repeat(5000)}`,
  ])('GET %s (a hostile path id) is 400, not a lookup', async (path) => {
    const res = note(await alice.get(path));

    expect(res.status).toBe(400);
    expect((res.body as ErrorBody).error.code).toBe('VALIDATION_ERROR');
  });
});

// --- 2.8 ---------------------------------------------------------------------------------------

describe('2.8 hostile request bodies and headers get safe client errors', () => {
  const ENDPOINTS = [
    ['/api/jobs', '{"title":"x","company":"y","sourceUrl":"https://example.com/a"}'],
    ['/api/applications', `{"jobId":"${SOME_ID}"}`],
    ['/api/extractions', `{"url":"${JOB_URL}"}`],
  ] as const;

  const CONTENT_TYPES = [
    'text/plain',
    'application/x-www-form-urlencoded',
    'application/xml',
    'multipart/form-data; boundary=x',
  ] as const;

  it.each(ENDPOINTS.flatMap(([path, raw]) => CONTENT_TYPES.map((type) => [path, type, raw] as const)))(
    'POST %s with content type %s is a 4xx and creates nothing',
    async (path, type, raw) => {
      const before = await counts();

      const res = note(await alice.post(path).set('Content-Type', type).send(raw));

      expectSafeClientError(res);
      expect(await counts()).toEqual(before);
      expect(enqueued).toHaveLength(0);
    },
  );

  it.each([
    ['an empty body with no content type', undefined],
    ['a JSON array', '[]'],
    ['a JSON string', '"x"'],
    ['JSON null', 'null'],
    ['a JSON number', '123'],
    ['single-quoted JSON', "{'title':'x'}"],
    ['truncated JSON', '{"title":"x"'],
    ['50,000 levels of nesting', `${'['.repeat(50_000)}${']'.repeat(50_000)}`],
  ])('POST /api/jobs with %s is a 4xx and creates nothing', async (_label, raw) => {
    const req = alice.post('/api/jobs');
    const res = note(raw === undefined ? await req : await req.type('json').send(raw));

    expectSafeClientError(res);
    expect(await Job.countDocuments()).toBe(0);
  });

  // Client mistakes in the HTTP envelope (not the JSON) should also be 4xx, never 500.
  it('POST /api/jobs with an unsupported charset is a 4xx', async () => {
    const res = note(await alice.post('/api/jobs').set('Content-Type', 'application/json; charset=utf-16').send('{}'));

    expectSafeClientError(res);
  });

  // FINDING (docs/TEST_RESULTS.md Phase 2, F-1): error.middleware.ts maps only the body-parser error
  // types `entity.parse.failed` and `entity.too.large`; every other one (an unsupported or invalid
  // Content-Encoding is a 4xx in body-parser) falls through to 500 INTERNAL_SERVER_ERROR. The 500
  // body is generic, so nothing leaks, but a client mistake is reported as a server fault and the
  // handler logs it as "Unhandled error". `it.fails` keeps the suite green while the defect exists
  // and turns red once it is fixed: then change these to plain `it`.
  it.fails('FINDING F-1: an unsupported Content-Encoding is a 4xx, not a 500', async () => {
    const res = note(
      await alice.post('/api/jobs').set({ 'Content-Type': 'application/json', 'Content-Encoding': 'zstd' }).send('{}'),
    );

    expectSafeClientError(res);
  });

  it.fails('FINDING F-1: a gzip header over a plain body is a 4xx, not a 500', async () => {
    const res = note(
      await alice.post('/api/jobs').set({ 'Content-Type': 'application/json', 'Content-Encoding': 'gzip' }).send('{}'),
    );

    expectSafeClientError(res);
  });

  it.each(ENDPOINTS)('POST %s over 1 MB is 413 PAYLOAD_TOO_LARGE, signed in or not', async (path) => {
    const oversized = JSON.stringify({ pad: 'x'.repeat(1_100_000) });

    for (const caller of [alice, request(app)]) {
      const res = note(await caller.post(path).type('json').send(oversized));

      expect(res.status).toBe(413);
      expect(expectSafeClientError(res).error.code).toBe('PAYLOAD_TOO_LARGE');
    }
  });

  it('answers a body of exactly the allowed size normally (below the limit is not a 413)', async () => {
    const res = note(await alice.post('/api/jobs').type('json').send({ ...publicJob, description: 'x'.repeat(20_001) }));

    expect(res.status).toBe(400); // too long for a description, but it was read and validated
    expect((res.body as ErrorBody).error.code).toBe('VALIDATION_ERROR');
  });
});

// --- 2.9 ---------------------------------------------------------------------------------------

function sessionCookie(res: request.Response): string {
  // supertest types every header as a string, but Node delivers Set-Cookie as an array.
  const raw: unknown = res.headers['set-cookie'];
  const cookies: string[] = Array.isArray(raw) ? (raw as string[]) : typeof raw === 'string' ? [raw] : [];
  const entry = cookies.find((cookie) => cookie.startsWith('jobvault.sid='));
  if (entry === undefined) {
    throw new Error('no session cookie was set');
  }
  const [pair = ''] = entry.split(';');
  return pair;
}

async function storedSessions(): Promise<number> {
  return (await mongoose.connection.db?.collection('sessions').countDocuments()) ?? -1;
}

describe('2.9 the old cookie after sign-out', () => {
  it('stops working, the session document is deleted, and replaying the cookie changes nothing', async () => {
    await clearTestDatabase();
    const agent = request.agent(app);
    const login = await agent.get(callbackPath({ ...aliceClaims, sub: 'google-carol', email: 'carol@example.com' }));
    const cookie = sessionCookie(login);
    expect(await storedSessions()).toBe(1);
    expect(note(await request(app).get('/api/auth/me').set('Cookie', cookie)).status).toBe(200);

    const logout = note(await agent.post('/api/auth/logout'));

    expect(logout.status).toBe(200);
    expect(await storedSessions()).toBe(0);
    for (const [method, path] of [
      ['get', '/api/auth/me'],
      ['get', '/api/jobs'],
      ['post', '/api/jobs'],
      ['get', '/api/dashboard'],
    ] as const) {
      const res = note(await request(app)[method](path).set('Cookie', cookie).send(publicJob));
      expect(res.status, `${method} ${path}`).toBe(401);
    }
    expect(await Job.countDocuments()).toBe(0);
    expect(note(await request(app).post('/api/auth/logout').set('Cookie', cookie)).status).toBe(200); // idempotent
  });

  it('treats a session whose stored expiry has passed as signed out even before MongoDB purges it', async () => {
    const cookie = sessionCookie(await request(app).get(callbackPath(aliceClaims)));
    await mongoose.connection.db?.collection('sessions').updateMany({}, { $set: { expires: new Date(Date.now() - 1000) } });

    const res = note(await request(app).get('/api/auth/me').set('Cookie', cookie));

    expect(res.status).toBe(401);
  });
});

// --- 2.10 --------------------------------------------------------------------------------------

describe('2.10 URLs that must be refused before any task is queued', () => {
  // The plan's list, minus the entries that extraction.routes.test.ts already posts through the
  // route (localhost, 127.0.0.1, [::1], 169.254.169.254, 2130706433, ftp, file, credentials with a
  // different host, port 8080). The address-form variants are covered at unit level in url-guard.test.ts.
  const URLS: [string, string][] = [
    ['0.0.0.0', 'http://0.0.0.0'],
    ['10.0.0.1', 'http://10.0.0.1'],
    ['172.16.0.1', 'http://172.16.0.1'],
    ['192.168.1.1', 'http://192.168.1.1'],
    ['dotted hex loopback', 'http://0x7f.0.0.1'],
    ['embedded credentials', 'http://user:pass@example.com'],
    ['javascript: scheme', 'javascript:alert(1)'],
    ['port 22', 'https://example.com:22'],
    ['a 3000-character URL', `https://example.com/${'a'.repeat(3000)}`],
    ['an empty string', ''],
    ['JobVault’s own API (health)', 'http://localhost:5000/api/health'],
    ['JobVault’s own API (jobs)', 'http://127.0.0.1:5000/api/jobs'],
    ['the metadata address on port 80', 'http://169.254.169.254/latest/meta-data/'],
  ];

  it.each(URLS)('%s is a 400, nothing is created or queued, and the URL is not echoed back', async (_label, url) => {
    const before = await counts();

    const res = note(await alice.post('/api/extractions').send({ url }));

    expect(res.status).toBe(400);
    const { error } = res.body as ErrorBody;
    expect(['VALIDATION_ERROR', 'URL_NOT_ALLOWED']).toContain(error.code);
    expect(res.text).not.toMatch(/user:pass|:pass@/);
    expect(await counts()).toEqual(before);
    expect(enqueued).toHaveLength(0);
  });
});

// --- 2.16 (in-process part) --------------------------------------------------------------------

describe('2.16 nothing secret appears in any response seen above', () => {
  it('has no session secret, Google client secret or MongoDB URI in a body or header', () => {
    const secrets = [process.env.SESSION_SECRET, process.env.GOOGLE_CLIENT_SECRET, process.env.MONGODB_URI].filter(
      (value): value is string => value !== undefined && value.length > 0,
    );

    expect(secrets).toHaveLength(3);
    expect(seen.length).toBeGreaterThan(100);
    for (const secret of secrets) {
      expect(seen.some((blob) => blob.includes(secret))).toBe(false);
    }
    expect(seen.some((blob) => /\\n\s+at\s|node_modules|"stack"/.test(blob))).toBe(false);
    expect(seen.some((blob) => blob.includes('x-powered-by'))).toBe(false);
  });
});
