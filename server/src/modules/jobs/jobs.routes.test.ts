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
    ['get', '/api/jobs/filters'],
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

describe('department field', () => {
  it('saves a department on create and update and clears it with null', async () => {
    const created = await alice.post('/api/jobs').send({ ...validJob, department: 'DESIGN' });
    expect(created.status).toBe(201);
    const job = (created.body as JobBody).data.job;
    expect(job.department).toBe('DESIGN');
    expect((await Job.findById(job.id))?.department).toBe('DESIGN');

    const updated = await alice.patch(`/api/jobs/${job.id}`).send({ department: 'DATA_AI' });
    expect(updated.status).toBe(200);
    expect((updated.body as JobBody).data.job.department).toBe('DATA_AI');

    const cleared = await alice.patch(`/api/jobs/${job.id}`).send({ department: null });
    expect((cleared.body as JobBody).data.job.department).toBeNull();
  });

  it('rejects an unknown department on create and update', async () => {
    expect((await alice.post('/api/jobs').send({ ...validJob, department: 'ENGINEERING' })).status).toBe(400);
    const id = await createAs(alice);
    const res = await alice.patch(`/api/jobs/${id}`).send({ department: 'ENGINEERING' });
    expect(res.status).toBe(400);
    expect((res.body as ErrorBody).error.code).toBe('VALIDATION_ERROR');
  });
});

describe('contact fields', () => {
  it('saves normalized contacts on create, replaces them on update and clears them with []', async () => {
    const created = await alice.post('/api/jobs').send({
      ...validJob,
      contactEmails: [' HR@Acme.example ', 'hr@acme.example'],
      contactPhones: [' +91 98765  43210 ', '+91 98765 43210'],
    });
    expect(created.status).toBe(201);
    const job = (created.body as JobBody).data.job;
    expect(job.contactEmails).toEqual(['hr@acme.example']);
    expect(job.contactPhones).toEqual(['+91 98765 43210']);

    const replaced = await alice.patch(`/api/jobs/${job.id}`).send({
      contactEmails: ['jobs@acme.example'],
      contactPhones: ['(044) 4567-8901'],
    });
    expect(replaced.status).toBe(200);
    expect((replaced.body as JobBody).data.job).toMatchObject({
      contactEmails: ['jobs@acme.example'],
      contactPhones: ['(044) 4567-8901'],
    });

    const cleared = await alice.patch(`/api/jobs/${job.id}`).send({ contactEmails: [], contactPhones: [] });
    expect(cleared.status).toBe(200);
    expect((cleared.body as JobBody).data.job).toMatchObject({ contactEmails: [], contactPhones: [] });
    const stored = await Job.findById(job.id);
    expect(stored?.contactEmails).toEqual([]);
    expect(stored?.contactPhones).toEqual([]);
  });

  it('rejects invalid contacts with 400 VALIDATION_ERROR and does not save them', async () => {
    const badEmail = await alice.post('/api/jobs').send({ ...validJob, contactEmails: ['not-an-email'] });
    const badPhone = await alice.post('/api/jobs').send({ ...validJob, contactPhones: ['123'] });

    expect(badEmail.status).toBe(400);
    expect((badEmail.body as ErrorBody).error.code).toBe('VALIDATION_ERROR');
    expect((badPhone.body as ErrorBody).error.code).toBe('VALIDATION_ERROR');
    expect(await Job.countDocuments()).toBe(0);
  });

  it('returns [] for contacts on a job stored before they existed', async () => {
    const aliceUser = await User.findOne({ email: 'alice@example.com' });
    const inserted = await Job.collection.insertOne({
      title: 'Old job',
      company: 'Old Co',
      sourceUrl: 'https://example.com/old',
      visibility: 'PUBLIC',
      createdBy: aliceUser!._id,
      skills: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const id = inserted.insertedId.toString();

    const detail = await bob.get(`/api/jobs/${id}`);
    const list = await bob.get('/api/jobs');

    expect(detail.status).toBe(200);
    expect((detail.body as JobBody).data.job).toMatchObject({ contactEmails: [], contactPhones: [] });
    const listed = (list.body as ListBody).data.jobs.find((job) => job.id === id);
    expect(listed).toMatchObject({ contactEmails: [], contactPhones: [] });
  });

  it('does not find a job by keyword search on its contacts', async () => {
    await createAs(alice, {
      ...validJob,
      title: 'Backend Engineer',
      contactEmails: ['secret-recruiter@acme.example'],
      contactPhones: ['98765 43210'],
    });

    expect(((await bob.get('/api/jobs').query({ q: 'secret-recruiter' })).body as ListBody).data.jobs).toEqual([]);
    expect(((await bob.get('/api/jobs').query({ q: '98765' })).body as ListBody).data.jobs).toEqual([]);
  });
});

describe('Explore filters and GET /api/jobs/filters', () => {
  interface FiltersBody {
    success: true;
    data: {
      filters: Record<string, { value: string; count: number }[] | { count: number }>;
    };
  }

  async function seedExplore(): Promise<{
    frontendId: string;
    internId: string;
    closedId: string;
    privateId: string;
    deletedId: string;
    communityId: string;
  }> {
    const frontendId = await createAs(alice, {
      ...validJob,
      title: 'Frontend Developer',
      location: 'Remote, Bengaluru',
      employmentType: 'Full-time',
      experience: '0-2 years',
      salary: '₹6L / yr',
      department: 'DESIGN',
      skills: ['React', 'C++'],
      closingDate: '2099-01-01',
    });
    const internId = await createAs(alice, {
      ...validJob,
      title: 'Data Intern',
      location: 'Pune, Maharashtra, India',
      employmentType: 'Internship',
      internshipDuration: '6 months',
      salary: '₹15,000/month',
      department: 'DATA_AI',
      skills: ['react', 'SQL'],
      closingDate: null,
    });
    const closedId = await createAs(alice, {
      ...validJob,
      title: 'Closed Design',
      location: 'Bengaluru',
      employmentType: 'Full-time',
      department: 'DESIGN',
      closingDate: '2000-01-02',
    });
    const privateId = await createAs(alice, {
      ...validJob,
      title: 'Private Design',
      location: 'Bengaluru',
      employmentType: 'Full-time',
      department: 'DESIGN',
      skills: ['React'],
      visibility: 'PRIVATE',
    });
    const deletedId = await createAs(alice, {
      ...validJob,
      title: 'Deleted Design',
      location: 'Bengaluru',
      department: 'DESIGN',
      skills: ['React'],
    });
    await alice.delete(`/api/jobs/${deletedId}`);
    const aliceUser = await User.findOne({ email: 'alice@example.com' });
    const community = await Job.create({
      title: 'Community Design',
      company: 'Acme',
      sourceUrl: 'https://example.com/community',
      visibility: 'COMMUNITY',
      communityIds: [],
      createdBy: aliceUser!._id,
      location: 'Bengaluru',
      department: 'DESIGN',
      skills: ['React'],
    });
    return { frontendId, internId, closedId, privateId, deletedId, communityId: community.id };
  }

  it('filters Explore by repeated lists, work mode, skill, location and openOnly', async () => {
    const ids = await seedExplore();

    const all = (await bob.get('/api/jobs')).body as ListBody;
    expect(all.data.jobs.map((job) => job.id).sort()).toEqual(
      [ids.frontendId, ids.internId, ids.closedId].sort(),
    );
    expect(JSON.stringify(all)).not.toContain('"facets"');
    expect(JSON.stringify(all)).not.toContain('skillKeys');

    const remoteDesign = (await bob.get('/api/jobs').query('department=DESIGN&department=DATA_AI&workMode=REMOTE'))
      .body as ListBody;
    expect(remoteDesign.data.jobs.map((job) => job.id)).toEqual([ids.frontendId]);

    const bothDepartments = (await bob.get('/api/jobs').query('department=DESIGN&department=DATA_AI'))
      .body as ListBody;
    expect(bothDepartments.data.jobs.map((job) => job.id).sort()).toEqual(
      [ids.frontendId, ids.internId, ids.closedId].sort(),
    );

    const open = (await bob.get('/api/jobs').query({ openOnly: 'true' })).body as ListBody;
    expect(open.data.jobs.map((job) => job.id).sort()).toEqual([ids.frontendId, ids.internId].sort());

    const regexLocation = (await bob.get('/api/jobs').query({ location: '.*' })).body as ListBody;
    expect(regexLocation.data.jobs).toEqual([]);

    const cpp = (await bob.get('/api/jobs').query({ skill: 'C++' })).body as ListBody;
    expect(cpp.data.jobs.map((job) => job.id)).toEqual([ids.frontendId]);

    const react = (await bob.get('/api/jobs').query({ skill: 'REACT' })).body as ListBody;
    expect(react.data.jobs.map((job) => job.id).sort()).toEqual([ids.frontendId, ids.internId].sort());
  });

  it('answers GET /api/jobs/filters with counts that exclude private, community and deleted jobs', async () => {
    const ids = await seedExplore();

    const res = await bob.get('/api/jobs/filters');

    expect(res.status).toBe(200);
    const { filters } = (res.body as FiltersBody).data;
    expect(filters.department).toEqual([
      { value: 'DESIGN', count: 2 },
      { value: 'DATA_AI', count: 1 },
    ]);
    expect(filters.location).toEqual([
      { value: 'Bengaluru', count: 2 },
      { value: 'Pune', count: 1 },
    ]);
    expect(filters.experience).toEqual({ count: 1 });
    expect(filters.jobType).toEqual([
      { value: 'FULL_TIME', count: 2 },
      { value: 'INTERNSHIP', count: 1 },
    ]);
    expect(filters.salary).toEqual([{ value: '6-10', count: 1 }]);
    expect(filters.stipend).toEqual([{ value: '10-20', count: 1 }]);
    expect(filters.duration).toEqual([{ value: '6', count: 1 }]);
    expect(filters.skill).toEqual([
      { value: 'React', count: 2 },
      { value: 'C++', count: 1 },
      { value: 'SQL', count: 1 },
    ]);
    expect(filters.postedWithin).toEqual([
      { value: '1', count: 3 },
      { value: '7', count: 3 },
      { value: '30', count: 3 },
    ]);
    expect(filters.openOnly).toEqual({ count: 2 });
    expect(JSON.stringify(res.body)).not.toContain('"facets"');
    expect(JSON.stringify(res.body)).not.toContain('skillKeys');
    expect(JSON.stringify(res.body)).not.toContain(ids.privateId);
    expect(JSON.stringify(res.body)).not.toContain(ids.communityId);
  });

  it('returns chosen options with count 0 and includes the department on job responses', async () => {
    await seedExplore();

    const res = await bob.get('/api/jobs/filters').query({
      department: 'OTHER',
      location: 'Nowhere',
      skill: 'Missing',
    });

    expect(res.status).toBe(200);
    const { filters } = (res.body as FiltersBody).data;
    expect(filters.department).toContainEqual({ value: 'OTHER', count: 0 });
    expect(filters.location).toContainEqual({ value: 'Nowhere', count: 0 });
    expect(filters.skill).toContainEqual({ value: 'Missing', count: 0 });

    const list = (await bob.get('/api/jobs')).body as ListBody;
    expect(list.data.jobs[0]).toHaveProperty('department');
  });

  it('filters Explore by website and returns the website code on jobs, filters and detail', async () => {
    const linkedin = await createAs(alice, {
      ...validJob,
      title: 'LinkedIn role',
      sourceUrl: 'https://www.linkedin.com/jobs/view/1',
    });
    const naukri = await createAs(alice, {
      ...validJob,
      title: 'Naukri role',
      sourceUrl: 'https://www.naukri.com/job/1',
    });
    await createAs(alice, { ...validJob, title: 'Other role', sourceUrl: 'https://example.com/job/1' });

    const list = (await bob.get('/api/jobs').query('site=LINKEDIN&site=NAUKRI')).body as ListBody;
    expect(list.data.jobs.map((job) => job.id).sort()).toEqual([linkedin, naukri].sort());
    expect(list.data.jobs.find((job) => job.id === linkedin)).toMatchObject({ site: 'LINKEDIN' });
    expect(list.data.jobs.find((job) => job.id === naukri)).toMatchObject({ site: 'NAUKRI' });

    const all = (await bob.get('/api/jobs')).body as ListBody;
    expect(all.data.jobs.find((job) => job.title === 'Other role')).toMatchObject({ site: 'OTHER' });

    const filters = (await bob.get('/api/jobs/filters').query({ site: 'LINKEDIN' })).body as FiltersBody;
    expect(filters.data.filters.site).toEqual([
      { value: 'LINKEDIN', count: 1 },
      { value: 'NAUKRI', count: 1 },
      { value: 'OTHER', count: 1 },
    ]);

    const detail = await bob.get(`/api/jobs/${linkedin}`);
    expect((detail.body as JobBody).data.job).toMatchObject({ site: 'LINKEDIN' });

    const mine = (await alice.get('/api/jobs/mine')).body as ListBody;
    expect(mine.data.jobs.find((job) => job.id === naukri)).toMatchObject({ site: 'NAUKRI' });
  });

  it('rejects invalid filter values and more than 20 values with 400', async () => {
    expect((await bob.get('/api/jobs').query({ department: 'FRIENDS' })).status).toBe(400);
    expect((await bob.get('/api/jobs').query({ site: 'FRIENDS' })).status).toBe(400);
    expect((await bob.get('/api/jobs/filters').query({ salary: '2-5' })).status).toBe(400);
    const overLimit = Array.from({ length: 21 }, () => 'department=DESIGN').join('&');
    expect((await bob.get(`/api/jobs?${overLimit}`)).status).toBe(400);
    expect((await bob.get(`/api/jobs?skill=${'x'.repeat(51)}`)).status).toBe(400);
    expect((await bob.get('/api/jobs').query({ sort: 'oldest' })).status).toBe(400);
    expect((await bob.get('/api/jobs').query({ experience: '51' })).status).toBe(400);
  });

  it('lists and counts a job stored without facets, returning department null', async () => {
    const aliceUser = await User.findOne({ email: 'alice@example.com' });
    const inserted = await Job.collection.insertOne({
      title: 'Old job',
      company: 'Old Co',
      sourceUrl: 'https://example.com/old',
      visibility: 'PUBLIC',
      createdBy: aliceUser!._id,
      skills: ['React'],
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const list = (await bob.get('/api/jobs')).body as ListBody;
    const job = list.data.jobs.find((item) => item.id === inserted.insertedId.toString());
    expect(job).toMatchObject({ title: 'Old job', department: null });
    expect(JSON.stringify(list)).not.toContain('"facets"');

    const filters = await bob.get('/api/jobs/filters');
    expect(filters.status).toBe(200);
    expect((filters.body as FiltersBody).data.filters.department).toEqual([]);
    expect((filters.body as FiltersBody).data.filters.openOnly).toEqual({ count: 1 });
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
