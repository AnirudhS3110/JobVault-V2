import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { loginAgent, registerFakeGoogleStrategy, type TestGoogleClaims } from '../../test/auth.js';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from '../../test/database.js';
import { User } from '../auth/user.model.js';
import { Job } from './job.model.js';

type Agent = ReturnType<typeof request.agent>;

interface ErrorBody {
  success: false;
  error: { code: string; message: string; details?: { path: string; message: string }[] };
}
interface JobBody {
  success: true;
  data: { job: Record<string, unknown> & { id: string } };
}
interface ListBody {
  success: true;
  data: {
    jobs: (Record<string, unknown> & { id: string; title: string })[];
    pagination: { page: number; limit: number; total: number; totalPages: number };
  };
}

const aliceClaims: TestGoogleClaims = {
  sub: 'google-alice',
  email: 'alice@example.com',
  email_verified: true,
  name: 'Alice',
  picture: 'https://example.com/alice.png',
};
const bobClaims: TestGoogleClaims = {
  sub: 'google-bob',
  email: 'bob@example.com',
  email_verified: true,
  name: 'Bob',
};

const validJob = {
  title: 'Backend Engineer',
  company: 'Acme',
  sourceUrl: 'https://example.com/jobs/1',
  visibility: 'PUBLIC',
};

let app: ReturnType<typeof createApp>;
let alice: Agent;
let bob: Agent;

async function createAs(agent: Agent, body: object = validJob): Promise<string> {
  const res = await agent.post('/api/jobs').send(body);
  expect(res.status).toBe(201);
  return (res.body as JobBody).data.job.id;
}

beforeAll(async () => {
  await startTestDatabase();
  await Promise.all([User.init(), Job.init()]);
  app = createApp();
  registerFakeGoogleStrategy();
});
afterAll(stopTestDatabase);
beforeEach(async () => {
  await clearTestDatabase();
  alice = await loginAgent(app, aliceClaims);
  bob = await loginAgent(app, bobClaims);
});

describe('authentication', () => {
  it.each([
    ['post', '/api/jobs'],
    ['get', '/api/jobs'],
    ['get', '/api/jobs/mine'],
    ['get', '/api/jobs/665f1c2e9b1e8a0012345678'],
    ['patch', '/api/jobs/665f1c2e9b1e8a0012345678'],
    ['delete', '/api/jobs/665f1c2e9b1e8a0012345678'],
  ] as const)('%s %s returns 401 without a session', async (method, path) => {
    const res = await request(app)[method](path).send({});

    expect(res.status).toBe(401);
    expect((res.body as ErrorBody).error.code).toBe('UNAUTHORIZED');
  });
});

describe('request body limit', () => {
  it('rejects a JSON body over 1 MB with 413 PAYLOAD_TOO_LARGE, not a validation error', async () => {
    const oversized = JSON.stringify({ ...validJob, description: 'x'.repeat(1_100_000) });

    const res = await alice.post('/api/jobs').type('json').send(oversized);

    expect(res.status).toBe(413);
    expect(res.body).toEqual({
      success: false,
      error: { code: 'PAYLOAD_TOO_LARGE', message: 'Request body is too large' },
    });
    expect(await Job.countDocuments()).toBe(0);
  });
});

describe('POST /api/jobs', () => {
  it('creates a job owned by the signed-in user and returns the envelope', async () => {
    const res = await alice.post('/api/jobs').send(validJob);
    const body = res.body as JobBody;

    expect(res.status).toBe(201);
    expect(body.success).toBe(true);
    expect(body.data.job).toMatchObject({
      title: 'Backend Engineer',
      company: 'Acme',
      visibility: 'PUBLIC',
      skills: [],
      description: null,
      isOwner: true,
      createdBy: { name: 'Alice', profilePicture: 'https://example.com/alice.png' },
    });
    expect(await Job.countDocuments()).toBe(1);
  });

  it('defaults to PRIVATE when visibility is omitted', async () => {
    const res = await alice
      .post('/api/jobs')
      .send({ title: validJob.title, company: validJob.company, sourceUrl: validJob.sourceUrl });

    expect((res.body as JobBody).data.job.visibility).toBe('PRIVATE');
  });

  it('returns 400 VALIDATION_ERROR with per-field details', async () => {
    const res = await alice.post('/api/jobs').send({ ...validJob, title: '', sourceUrl: 'javascript:1' });
    const body = res.body as ErrorBody;

    expect(res.status).toBe(400);
    expect(body.error.code).toBe('VALIDATION_ERROR');
    expect(body.error.details?.map((d) => d.path).sort()).toEqual(['sourceUrl', 'title']);
    expect(await Job.countDocuments()).toBe(0);
  });

  it('rejects attempts to set the creator or deletion state', async () => {
    const bobId = (await User.findOne({ email: 'bob@example.com' }))?.id;

    const res = await alice.post('/api/jobs').send({ ...validJob, createdBy: bobId, deletedAt: null });

    expect(res.status).toBe(400);
    expect(await Job.countDocuments()).toBe(0);
  });

  it('returns 400 INVALID_JSON for a malformed body', async () => {
    const res = await alice
      .post('/api/jobs')
      .set('Content-Type', 'application/json')
      .send('{"title":');

    expect(res.status).toBe(400);
    expect((res.body as ErrorBody).error.code).toBe('INVALID_JSON');
  });
});

describe('visibility between two users', () => {
  it('shows other users only PUBLIC jobs in Explore and hides PRIVATE ones everywhere', async () => {
    const publicId = await createAs(alice, { ...validJob, title: 'Public one' });
    const privateId = await createAs(alice, { ...validJob, title: 'Private one', visibility: 'PRIVATE' });

    const explore = await bob.get('/api/jobs');
    const exploreBody = explore.body as ListBody;
    expect(explore.status).toBe(200);
    expect(exploreBody.data.jobs.map((job) => job.id)).toEqual([publicId]);
    expect(exploreBody.data.pagination.total).toBe(1);

    expect((await bob.get(`/api/jobs/${publicId}`)).status).toBe(200);
    const hidden = await bob.get(`/api/jobs/${privateId}`);
    expect(hidden.status).toBe(404);
    expect((hidden.body as ErrorBody).error.code).toBe('NOT_FOUND');

    expect(((await bob.get('/api/jobs/mine')).body as ListBody).data.jobs).toEqual([]);
    expect(((await alice.get('/api/jobs/mine')).body as ListBody).data.jobs).toHaveLength(2);
  });

  it('lets only the creator edit and delete', async () => {
    const publicId = await createAs(alice);
    const privateId = await createAs(alice, { ...validJob, visibility: 'PRIVATE' });

    const editPublic = await bob.patch(`/api/jobs/${publicId}`).send({ title: 'Hacked' });
    expect(editPublic.status).toBe(403);
    expect((editPublic.body as ErrorBody).error.code).toBe('FORBIDDEN');
    expect((await bob.delete(`/api/jobs/${publicId}`)).status).toBe(403);
    expect((await bob.patch(`/api/jobs/${privateId}`).send({ title: 'x' })).status).toBe(404);
    expect((await bob.delete(`/api/jobs/${privateId}`)).status).toBe(404);
    expect((await Job.findById(publicId))?.title).toBe('Backend Engineer');

    const edited = await alice.patch(`/api/jobs/${publicId}`).send({ title: 'Renamed' });
    expect(edited.status).toBe(200);
    expect((edited.body as JobBody).data.job.title).toBe('Renamed');
  });

  it('removes a job from Explore when the creator makes it private', async () => {
    const id = await createAs(alice);
    expect(((await bob.get('/api/jobs')).body as ListBody).data.jobs).toHaveLength(1);

    const res = await alice.patch(`/api/jobs/${id}`).send({ visibility: 'PRIVATE' });

    expect(res.status).toBe(200);
    expect(((await bob.get('/api/jobs')).body as ListBody).data.jobs).toHaveLength(0);
    expect((await bob.get(`/api/jobs/${id}`)).status).toBe(404);
  });
});

describe('DELETE /api/jobs/:id', () => {
  it('soft-deletes and makes the job vanish from every endpoint', async () => {
    const id = await createAs(alice);

    const res = await alice.delete(`/api/jobs/${id}`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: { deleted: true } });
    expect((await Job.findById(id))?.deletedAt).toBeInstanceOf(Date);
    expect(((await bob.get('/api/jobs')).body as ListBody).data.jobs).toHaveLength(0);
    expect(((await alice.get('/api/jobs/mine')).body as ListBody).data.jobs).toHaveLength(0);
    expect((await alice.get(`/api/jobs/${id}`)).status).toBe(404);
    expect((await alice.patch(`/api/jobs/${id}`).send({ title: 'x' })).status).toBe(404);
    expect((await alice.delete(`/api/jobs/${id}`)).status).toBe(404);
  });

  it('records REMOVED_BY_CREATOR by default and FAKE_OR_MISLEADING when asked', async () => {
    const plainId = await createAs(alice);
    const fakeId = await createAs(alice);

    expect((await alice.delete(`/api/jobs/${plainId}`)).status).toBe(200);
    expect((await alice.delete(`/api/jobs/${fakeId}`).query({ reason: 'FAKE_OR_MISLEADING' })).status).toBe(
      200,
    );

    expect((await Job.findById(plainId))?.deletionReason).toBe('REMOVED_BY_CREATOR');
    expect((await Job.findById(fakeId))?.deletionReason).toBe('FAKE_OR_MISLEADING');
  });

  it('rejects an unknown reason and leaves the job in place', async () => {
    const id = await createAs(alice);

    const res = await alice.delete(`/api/jobs/${id}`).query({ reason: 'BORED' });

    expect(res.status).toBe(400);
    expect((res.body as ErrorBody).error.code).toBe('VALIDATION_ERROR');
    expect((await Job.findById(id))?.deletedAt).toBeNull();
  });

  it('does not let a non-creator mark someone else’s job as fake', async () => {
    const id = await createAs(alice);

    const res = await bob.delete(`/api/jobs/${id}`).query({ reason: 'FAKE_OR_MISLEADING' });

    expect(res.status).toBe(403);
    expect((await Job.findById(id))?.deletedAt).toBeNull();
  });
});

describe('GET /api/jobs (Explore)', () => {
  it('searches by keyword and paginates', async () => {
    await createAs(alice, { ...validJob, title: 'React Developer' });
    await createAs(alice, { ...validJob, title: 'Go Developer' });
    await createAs(alice, { ...validJob, title: 'Data Analyst' });

    const search = (await bob.get('/api/jobs').query({ q: 'developer' })).body as ListBody;
    const paged = (await bob.get('/api/jobs').query({ limit: 2, page: 2 })).body as ListBody;

    expect(search.data.jobs.map((job) => job.title).sort()).toEqual(['Go Developer', 'React Developer']);
    expect(search.data.pagination.total).toBe(2);
    expect(paged.data.jobs.map((job) => job.title)).toEqual(['React Developer']);
    expect(paged.data.pagination).toEqual({ page: 2, limit: 2, total: 3, totalPages: 2 });
  });

  it('lists newest first and omits descriptions', async () => {
    await createAs(alice, { ...validJob, title: 'first', description: 'long text' });
    await createAs(alice, { ...validJob, title: 'second' });

    const { jobs } = ((await bob.get('/api/jobs')).body as ListBody).data;

    expect(jobs.map((job) => job.title)).toEqual(['second', 'first']);
    expect(jobs[0]).not.toHaveProperty('description');
  });

  it('rejects invalid pagination with 400', async () => {
    expect((await bob.get('/api/jobs').query({ limit: 51 })).status).toBe(400);
    expect((await bob.get('/api/jobs').query({ page: 0 })).status).toBe(400);
  });
});

describe('GET /api/jobs/mine', () => {
  it('is routed as My Contributions, not as a job id, and supports a visibility filter', async () => {
    await createAs(alice, { ...validJob, title: 'pub' });
    await createAs(alice, { ...validJob, title: 'priv', visibility: 'PRIVATE' });

    const all = await alice.get('/api/jobs/mine');
    const privateOnly = await alice.get('/api/jobs/mine').query({ visibility: 'PRIVATE' });

    expect(all.status).toBe(200);
    expect((all.body as ListBody).data.jobs).toHaveLength(2);
    expect((privateOnly.body as ListBody).data.jobs.map((job) => job.title)).toEqual(['priv']);
    expect((await alice.get('/api/jobs/mine').query({ visibility: 'FRIENDS' })).status).toBe(400);
  });
});

describe('GET /api/jobs/:id', () => {
  it('returns the full job with its description', async () => {
    const id = await createAs(alice, { ...validJob, description: 'Details here' });

    const res = await bob.get(`/api/jobs/${id}`);

    expect((res.body as JobBody).data.job).toMatchObject({
      description: 'Details here',
      isOwner: false,
    });
  });

  it('returns 400 for a malformed id and 404 for an unknown one', async () => {
    expect((await alice.get('/api/jobs/not-an-id')).status).toBe(400);
    expect((await alice.get('/api/jobs/665f1c2e9b1e8a0012345678')).status).toBe(404);
  });
});

describe('PATCH /api/jobs/:id validation', () => {
  it('rejects an empty update and server-controlled fields', async () => {
    const id = await createAs(alice);

    expect((await alice.patch(`/api/jobs/${id}`).send({})).status).toBe(400);
    expect((await alice.patch(`/api/jobs/${id}`).send({ createdBy: 'x' })).status).toBe(400);
    expect((await alice.patch(`/api/jobs/${id}`).send({ deletedAt: null })).status).toBe(400);
  });
});

describe('response privacy', () => {
  it('never exposes deletedAt, the creator id, email or Google id', async () => {
    const id = await createAs(alice, { ...validJob, description: 'text' });

    const detail = JSON.stringify((await bob.get(`/api/jobs/${id}`)).body);
    const list = JSON.stringify((await bob.get('/api/jobs')).body);

    for (const payload of [detail, list]) {
      expect(payload).not.toContain('deletedAt');
      expect(payload).not.toContain('alice@example.com');
      expect(payload).not.toContain('google-alice');
    }
    const alicesUserId = (await User.findOne({ email: 'alice@example.com' }))?.id as string;
    expect(detail).not.toContain(alicesUserId);
    expect(list).not.toContain(alicesUserId);
  });
});
