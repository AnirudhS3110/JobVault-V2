import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { loginAgent, registerFakeGoogleStrategy, type TestGoogleClaims } from '../../test/auth.js';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from '../../test/database.js';
import { User } from '../auth/user.model.js';
import { Job } from '../jobs/job.model.js';
import { Application } from './application.model.js';

type Agent = ReturnType<typeof request.agent>;

interface ErrorBody {
  success: false;
  error: { code: string; message: string; details?: { path: string; message: string }[] };
}
interface AppBody {
  success: true;
  data: { application: Record<string, unknown> & { id: string; availability: Record<string, unknown> } };
}
interface ListBody {
  success: true;
  data: {
    applications: (Record<string, unknown> & { id: string })[];
    pagination: { page: number; limit: number; total: number; totalPages: number };
  };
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

const validJob = {
  title: 'Backend Engineer',
  company: 'Acme',
  description: 'Build APIs',
  sourceUrl: 'https://example.com/jobs/1',
  visibility: 'PUBLIC',
};

let app: ReturnType<typeof createApp>;
let alice: Agent;
let bob: Agent;

async function createJobAs(agent: Agent, body: object = validJob): Promise<string> {
  const res = await agent.post('/api/jobs').send(body);
  expect(res.status).toBe(201);
  return (res.body as { data: { job: { id: string } } }).data.job.id;
}

async function saveAs(agent: Agent, jobId: string): Promise<string> {
  const res = await agent.post('/api/applications').send({ jobId });
  expect([200, 201]).toContain(res.status);
  return (res.body as AppBody).data.application.id;
}

beforeAll(async () => {
  await startTestDatabase();
  await Promise.all([User.init(), Job.init(), Application.init()]);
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
    ['post', '/api/applications'],
    ['get', '/api/applications'],
    ['get', '/api/applications/665f1c2e9b1e8a0012345678'],
    ['patch', '/api/applications/665f1c2e9b1e8a0012345678'],
    ['delete', '/api/applications/665f1c2e9b1e8a0012345678'],
  ] as const)('%s %s needs a session', async (method, path) => {
    const res = await request(app)[method](path).send({});

    expect(res.status).toBe(401);
    expect((res.body as ErrorBody).error.code).toBe('UNAUTHORIZED');
  });
});

describe('POST /api/applications', () => {
  it('bookmarks a PUBLIC job: 201 with a SAVED application and the job, then 200 on repeat', async () => {
    const jobId = await createJobAs(alice);

    const first = await bob.post('/api/applications').send({ jobId });
    const second = await bob.post('/api/applications').send({ jobId });

    expect(first.status).toBe(201);
    const body = (first.body as AppBody).data.application;
    expect(body).toMatchObject({
      jobId,
      status: 'SAVED',
      appliedAt: null,
      notes: null,
      availability: { state: 'AVAILABLE', reason: null },
      job: { id: jobId, title: 'Backend Engineer', description: 'Build APIs', isOwner: false },
    });
    expect(second.status).toBe(200);
    expect((second.body as AppBody).data.application.id).toBe(body.id);
    expect(await Application.countDocuments()).toBe(1);
  });

  it('never returns the user id or other private fields', async () => {
    const jobId = await createJobAs(alice);

    const res = await bob.post('/api/applications').send({ jobId });
    const text = JSON.stringify(res.body);

    expect(text).not.toContain('userId');
    expect(text).not.toContain('deletedAt');
    expect(text).not.toContain('alice@example.com');
    expect(text).not.toContain('google-alice');
  });

  it('rejects a body that names a user, a status or any other field', async () => {
    const jobId = await createJobAs(alice);
    const someoneElse = new mongoose.Types.ObjectId().toString();

    for (const extra of [{ userId: someoneElse }, { status: 'OFFER' }, { notes: 'x' }]) {
      const res = await bob.post('/api/applications').send({ jobId, ...extra });
      expect(res.status).toBe(400);
      expect((res.body as ErrorBody).error.code).toBe('VALIDATION_ERROR');
    }
    expect(await Application.countDocuments()).toBe(0);
  });

  it('rejects a missing, malformed or non-string job id, and malformed JSON', async () => {
    for (const body of [{}, { jobId: 'nope' }, { jobId: 5 }]) {
      const res = await bob.post('/api/applications').send(body);
      expect(res.status).toBe(400);
      expect((res.body as ErrorBody).error.code).toBe('VALIDATION_ERROR');
    }
    const bad = await bob
      .post('/api/applications')
      .set('Content-Type', 'application/json')
      .send('{"jobId":');
    expect(bad.status).toBe(400);
    expect((bad.body as ErrorBody).error.code).toBe('INVALID_JSON');
  });

  it('answers 404 for another user’s PRIVATE job, a deleted job and an unknown job', async () => {
    const privateId = await createJobAs(alice, { ...validJob, visibility: 'PRIVATE' });
    const deletedId = await createJobAs(alice);
    await alice.delete(`/api/jobs/${deletedId}`);

    for (const jobId of [privateId, deletedId, new mongoose.Types.ObjectId().toString()]) {
      const res = await bob.post('/api/applications').send({ jobId });
      expect(res.status).toBe(404);
      expect((res.body as ErrorBody).error.code).toBe('NOT_FOUND');
    }
    expect(await Application.countDocuments()).toBe(0);
  });

  it('lets a user track their own PRIVATE job', async () => {
    const jobId = await createJobAs(alice, { ...validJob, visibility: 'PRIVATE' });

    const res = await alice.post('/api/applications').send({ jobId });

    expect(res.status).toBe(201);
    expect((res.body as AppBody).data.application.availability.state).toBe('AVAILABLE');
  });
});

describe('GET /api/applications', () => {
  it('gives every job in the tracker its website code', async () => {
    const jobId = await createJobAs(alice, {
      ...validJob,
      sourceUrl: 'https://www.linkedin.com/jobs/view/42',
    });
    const savedId = await saveAs(bob, jobId);

    const list = (await bob.get('/api/applications')).body as {
      data: { applications: { id: string; job: Record<string, unknown> | null }[] };
    };
    expect(list.data.applications.find((item) => item.id === savedId)?.job).toMatchObject({
      id: jobId,
      site: 'LINKEDIN',
    });

    const detail = (await bob.get(`/api/applications/${savedId}`)).body as {
      data: { application: { job: Record<string, unknown> | null } };
    };
    expect(detail.data.application.job).toMatchObject({ id: jobId, site: 'LINKEDIN' });
  });

  it('lists only the caller’s tracker, filters by status and paginates', async () => {
    const [j1, j2, j3] = [
      await createJobAs(alice, { ...validJob, title: 'One' }),
      await createJobAs(alice, { ...validJob, title: 'Two' }),
      await createJobAs(alice, { ...validJob, title: 'Three' }),
    ];
    const a1 = await saveAs(bob, j1);
    await saveAs(bob, j2);
    await saveAs(alice, j3);
    await bob.patch(`/api/applications/${a1}`).send({ status: 'INTERVIEW' });

    const all = (await bob.get('/api/applications')).body as ListBody;
    const interviews = (await bob.get('/api/applications').query({ status: 'INTERVIEW' })).body as ListBody;
    const paged = (await bob.get('/api/applications').query({ limit: 1, page: 2 })).body as ListBody;
    const aliceList = (await alice.get('/api/applications')).body as ListBody;

    expect(all.data.applications).toHaveLength(2);
    expect(all.data.applications[0]?.id).toBe(a1);
    expect(all.data.pagination).toEqual({ page: 1, limit: 50, total: 2, totalPages: 1 });
    expect(interviews.data.applications.map((item) => item.id)).toEqual([a1]);
    expect(paged.data.applications).toHaveLength(1);
    expect(paged.data.pagination).toMatchObject({ page: 2, limit: 1, total: 2, totalPages: 2 });
    expect(aliceList.data.applications).toHaveLength(1);
    expect(JSON.stringify(all)).not.toContain('"description"');
  });

  it('rejects an invalid status, page or limit', async () => {
    for (const query of [{ status: 'HIRED' }, { page: 0 }, { limit: 101 }, { limit: 'many' }]) {
      const res = await bob.get('/api/applications').query(query);
      expect(res.status).toBe(400);
      expect((res.body as ErrorBody).error.code).toBe('VALIDATION_ERROR');
    }
  });
});

describe('GET, PATCH and DELETE /api/applications/:id', () => {
  it('lets the owner read, update and delete their record', async () => {
    const jobId = await createJobAs(alice);
    const id = await saveAs(bob, jobId);

    const read = await bob.get(`/api/applications/${id}`);
    const patched = await bob
      .patch(`/api/applications/${id}`)
      .send({ status: 'APPLIED', notes: '  sent CV  ', appliedAt: '2026-12-01' });
    const removed = await bob.delete(`/api/applications/${id}`);

    expect(read.status).toBe(200);
    expect((read.body as AppBody).data.application.job).toMatchObject({ description: 'Build APIs' });
    expect(patched.status).toBe(200);
    expect((patched.body as AppBody).data.application).toMatchObject({
      status: 'APPLIED',
      notes: 'sent CV',
      appliedAt: '2026-12-01T00:00:00.000Z',
    });
    expect(removed.status).toBe(200);
    expect(removed.body).toEqual({ success: true, data: { deleted: true } });
    expect((await bob.get(`/api/applications/${id}`)).status).toBe(404);
    expect(await Job.countDocuments()).toBe(1);
  });

  it('answers 404 to a user who tries to read, change or remove someone else’s record', async () => {
    const jobId = await createJobAs(alice);
    const id = await saveAs(bob, jobId);

    const read = await alice.get(`/api/applications/${id}`);
    const patch = await alice.patch(`/api/applications/${id}`).send({ status: 'OFFER', notes: 'mine' });
    const remove = await alice.delete(`/api/applications/${id}`);

    for (const res of [read, patch, remove]) {
      expect(res.status).toBe(404);
      expect((res.body as ErrorBody).error.code).toBe('NOT_FOUND');
    }
    expect(await Application.findById(id).lean()).toMatchObject({ status: 'SAVED', notes: null });
  });

  it('rejects malformed ids with 400 and unknown ids with 404', async () => {
    expect((await bob.get('/api/applications/not-an-id')).status).toBe(400);
    expect((await bob.patch('/api/applications/not-an-id').send({ status: 'OFFER' })).status).toBe(400);
    expect((await bob.delete('/api/applications/not-an-id')).status).toBe(400);
    const unknown = new mongoose.Types.ObjectId().toString();
    expect((await bob.get(`/api/applications/${unknown}`)).status).toBe(404);
  });

  it('rejects bad patch bodies and fields a client must not set', async () => {
    const id = await saveAs(bob, await createJobAs(alice));
    const someoneElse = new mongoose.Types.ObjectId().toString();
    const bodies = [
      {},
      { status: 'HIRED' },
      { status: null },
      { notes: 'a'.repeat(5001) },
      { appliedAt: 'yesterday' },
      { userId: someoneElse },
      { jobId: someoneElse },
      { savedAt: '2026-01-01' },
      { statusUpdatedAt: '2026-01-01' },
    ];

    for (const body of bodies) {
      const res = await bob.patch(`/api/applications/${id}`).send(body);
      expect(res.status).toBe(400);
      expect((res.body as ErrorBody).error.code).toBe('VALIDATION_ERROR');
    }
    const bobUser = await User.findOne({ email: 'bob@example.com' });
    const stored = await Application.findById(id).lean();
    expect(stored?.status).toBe('SAVED');
    expect(stored?.userId.toString()).toBe(bobUser?.id);
    expect(stored?.jobId.toString()).not.toBe(someoneElse);
  });
});

describe('when the creator withdraws a tracked job', () => {
  it('shows HIDDEN_BY_POSTER after PATCH visibility PRIVATE, keeps the record, and recovers', async () => {
    const jobId = await createJobAs(alice);
    const id = await saveAs(bob, jobId);
    await bob.patch(`/api/applications/${id}`).send({ status: 'INTERVIEW', notes: 'round 2' });

    expect((await alice.patch(`/api/jobs/${jobId}`).send({ visibility: 'PRIVATE' })).status).toBe(200);
    const hidden = (await bob.get(`/api/applications/${id}`)).body as AppBody;
    const listed = (await bob.get('/api/applications')).body as ListBody;

    expect(hidden.data.application).toMatchObject({
      status: 'INTERVIEW',
      notes: 'round 2',
      availability: { state: 'HIDDEN_BY_POSTER', reason: null },
      job: null,
    });
    expect(listed.data.applications[0]).toMatchObject({ job: null });
    expect(JSON.stringify([hidden, listed])).not.toContain('Backend Engineer');
    expect((await bob.get(`/api/jobs/${jobId}`)).status).toBe(404);
    expect(((await bob.get('/api/jobs')).body as { data: { jobs: unknown[] } }).data.jobs).toHaveLength(0);

    await alice.patch(`/api/jobs/${jobId}`).send({ visibility: 'PUBLIC' });
    const back = (await bob.get(`/api/applications/${id}`)).body as AppBody;
    expect(back.data.application.availability.state).toBe('AVAILABLE');
  });

  it('shows REMOVED with the reason after DELETE ?reason=FAKE_OR_MISLEADING, and blocks new saves', async () => {
    const jobId = await createJobAs(alice);
    const id = await saveAs(bob, jobId);

    expect(
      (await alice.delete(`/api/jobs/${jobId}`).query({ reason: 'FAKE_OR_MISLEADING' })).status,
    ).toBe(200);
    const removed = (await bob.get(`/api/applications/${id}`)).body as AppBody;

    expect(removed.data.application).toMatchObject({
      status: 'SAVED',
      availability: { state: 'REMOVED', reason: 'FAKE_OR_MISLEADING' },
      job: null,
    });
    expect(JSON.stringify(removed)).not.toContain('Backend Engineer');
    expect((await bob.get(`/api/jobs/${jobId}`)).status).toBe(404);
    expect((await alice.post('/api/applications').send({ jobId })).status).toBe(404);
    expect((await bob.post('/api/applications').send({ jobId })).status).toBe(404);
  });

  it('shows REMOVED_BY_CREATOR for a plain delete, and lets the tracker clear the card', async () => {
    const jobId = await createJobAs(alice);
    const id = await saveAs(bob, jobId);

    await alice.delete(`/api/jobs/${jobId}`);
    const removed = (await bob.get(`/api/applications/${id}`)).body as AppBody;
    const cleared = await bob.delete(`/api/applications/${id}`);

    expect(removed.data.application.availability).toEqual({
      state: 'REMOVED',
      reason: 'REMOVED_BY_CREATOR',
    });
    expect(cleared.status).toBe(200);
    expect(await Application.countDocuments()).toBe(0);
  });
});

describe('saved state on job endpoints', () => {
  it('shows the caller’s own application on Explore, job detail and My Contributions', async () => {
    const jobId = await createJobAs(alice);
    const id = await saveAs(bob, jobId);
    await bob.patch(`/api/applications/${id}`).send({ status: 'OFFER' });

    const explore = (await bob.get('/api/jobs')).body as { data: { jobs: { application: unknown }[] } };
    const detail = (await bob.get(`/api/jobs/${jobId}`)).body as { data: { job: { application: unknown } } };
    const exploreAlice = (await alice.get('/api/jobs')).body as { data: { jobs: { application: unknown }[] } };
    const mine = (await alice.get('/api/jobs/mine')).body as { data: { jobs: { application: unknown }[] } };

    expect(explore.data.jobs[0]?.application).toEqual({ id, status: 'OFFER' });
    expect(detail.data.job.application).toEqual({ id, status: 'OFFER' });
    expect(exploreAlice.data.jobs[0]?.application).toBeNull();
    expect(mine.data.jobs[0]?.application).toBeNull();
  });
});
