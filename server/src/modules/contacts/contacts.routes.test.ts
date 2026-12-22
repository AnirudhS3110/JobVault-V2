import { Types } from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { loginAgent, registerFakeGoogleStrategy } from '../../test/auth.js';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from '../../test/database.js';
import { User } from '../auth/user.model.js';
import { CommunityMembership } from '../communities/community-membership.model.js';
import { Community } from '../communities/community.model.js';
import { Job } from '../jobs/job.model.js';

type Agent = ReturnType<typeof request.agent>;

interface JobBody {
  id: string;
  title: string;
}
interface ContactJob {
  id: string;
  title: string;
  visibility: string;
  communities: { id: string; name: string }[];
}
interface CompanyRow {
  company: string;
  emails: string[];
  phones: string[];
  jobs: ContactJob[];
  jobCount: number;
}
interface ContactsBody {
  companies: CompanyRow[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}
interface ErrorBody {
  error: { code: string };
}

let app: ReturnType<typeof createApp>;
let admin: Agent;
let poster: Agent;
let member: Agent;
let outsider: Agent;
let seq = 0;

function login(name: string): Promise<Agent> {
  return loginAgent(app, {
    sub: `google-${name}`,
    email: `${name}@example.com`,
    email_verified: true,
    name,
  });
}
function dataOf<T>(res: request.Response): T {
  return (res.body as { data: T }).data;
}
async function userIdOf(name: string): Promise<string> {
  return (await User.findOne({ email: `${name}@example.com` }).orFail())._id.toString();
}
async function createCommunity(agent: Agent, name: string): Promise<string> {
  const res = await agent.post('/api/communities').send({ name });
  expect(res.status).toBe(201);
  return dataOf<{ community: { id: string } }>(res).community.id;
}
async function addMember(
  communityId: string,
  name: string,
  status: 'ACTIVE' | 'PENDING' = 'ACTIVE',
): Promise<void> {
  await CommunityMembership.create({
    communityId,
    userId: await userIdOf(name),
    status,
    role: 'MEMBER',
    joinedAt: status === 'ACTIVE' ? new Date() : null,
  });
}
async function createJob(agent: Agent, fields: Record<string, unknown> = {}): Promise<string> {
  seq += 1;
  const res = await agent.post('/api/jobs').send({
    title: `Role ${seq}`,
    company: 'Acme',
    sourceUrl: `https://example.com/jobs/${seq}`,
    visibility: 'PUBLIC',
    ...fields,
  });
  expect(res.status).toBe(201);
  return dataOf<{ job: JobBody }>(res).job.id;
}
async function setCreatedAt(id: string, createdAt: Date): Promise<void> {
  await Job.collection.updateOne({ _id: new Types.ObjectId(id) }, { $set: { createdAt } });
}
async function contacts(agent: Agent, query: Record<string, unknown> = {}): Promise<ContactsBody> {
  const res = await agent.get('/api/contacts').query(query);
  expect(res.status).toBe(200);
  return dataOf<ContactsBody>(res);
}

beforeAll(async () => {
  await startTestDatabase();
  await Promise.all([User.init(), Job.init(), Community.init(), CommunityMembership.init()]);
  app = createApp();
  registerFakeGoogleStrategy();
});
afterAll(stopTestDatabase);
beforeEach(async () => {
  await clearTestDatabase();
  admin = await login('admin');
  poster = await login('poster');
  member = await login('member');
  outsider = await login('outsider');
});

describe('GET /api/contacts authentication and query', () => {
  it('requires a session', async () => {
    const res = await request(app).get('/api/contacts');

    expect(res.status).toBe(401);
    expect((res.body as ErrorBody).error.code).toBe('UNAUTHORIZED');
  });

  it('answers an empty page when there are no contacts', async () => {
    await createJob(poster, { title: 'No contacts' });

    expect(await contacts(outsider)).toEqual({
      companies: [],
      pagination: { page: 1, limit: 20, total: 0, totalPages: 0 },
    });
  });

  it.each([
    { q: 'x'.repeat(101) },
    { page: '0' },
    { page: '1.5' },
    { limit: '0' },
    { limit: '51' },
    { page: 'abc' },
  ])('rejects the invalid query %j', async (query) => {
    const res = await outsider.get('/api/contacts').query(query);

    expect(res.status).toBe(400);
    expect((res.body as ErrorBody).error.code).toBe('VALIDATION_ERROR');
  });
});

describe('GET /api/contacts visibility', () => {
  it('shows a public job with contacts to anyone', async () => {
    const jobId = await createJob(poster, {
      title: 'Backend Engineer',
      company: 'Acme',
      contactEmails: ['hr@acme.example'],
      contactPhones: ['+91 98765 43210'],
    });

    const result = await contacts(outsider);

    expect(result.companies).toEqual([
      {
        company: 'Acme',
        emails: ['hr@acme.example'],
        phones: ['+91 98765 43210'],
        jobs: [{ id: jobId, title: 'Backend Engineer', visibility: 'PUBLIC', communities: [] }],
        jobCount: 1,
      },
    ]);
  });

  it('shows a private job only to its poster', async () => {
    const jobId = await createJob(poster, {
      title: 'Private Role',
      company: 'Secret Co',
      visibility: 'PRIVATE',
      contactEmails: ['private@secret.example'],
    });

    expect((await contacts(outsider)).companies).toEqual([]);
    expect((await contacts(member)).companies).toEqual([]);
    expect((await contacts(poster)).companies).toEqual([
      {
        company: 'Secret Co',
        emails: ['private@secret.example'],
        phones: [],
        jobs: [{ id: jobId, title: 'Private Role', visibility: 'PRIVATE', communities: [] }],
        jobCount: 1,
      },
    ]);
  });

  it('shows a community job only to active members, not pending ones, and takes it away after leaving', async () => {
    const batch = await createCommunity(admin, 'Batch 2027');
    const pending = await login('pending');
    await addMember(batch, 'poster');
    await addMember(batch, 'member');
    await addMember(batch, 'pending', 'PENDING');
    const jobId = await createJob(poster, {
      title: 'Community Role',
      company: 'Shared Co',
      visibility: 'COMMUNITY',
      communityIds: [batch],
      contactEmails: ['team@shared.example'],
    });

    expect((await contacts(member)).companies).toMatchObject([
      {
        company: 'Shared Co',
        emails: ['team@shared.example'],
        jobs: [
          {
            id: jobId,
            title: 'Community Role',
            visibility: 'COMMUNITY',
            communities: [{ id: batch, name: 'Batch 2027' }],
          },
        ],
        jobCount: 1,
      },
    ]);
    expect((await contacts(pending)).companies).toEqual([]);
    expect((await contacts(outsider)).companies).toEqual([]);
    expect((await contacts(poster)).companies).toHaveLength(1);

    const left = await member.delete(`/api/communities/${batch}/members/me`);
    expect(left.status).toBe(200);

    expect((await contacts(member)).companies).toEqual([]);
    expect((await contacts(poster)).companies).toHaveLength(1);
  });

  it('shows only the communities the caller may see on a job', async () => {
    const batch = await createCommunity(admin, 'Batch 2027');
    const friends = await createCommunity(admin, 'Friends');
    await addMember(batch, 'poster');
    await addMember(friends, 'poster');
    await addMember(batch, 'member');
    await createCommunity(admin, 'Other');
    const jobId = await createJob(poster, {
      title: 'Both communities',
      visibility: 'COMMUNITY',
      communityIds: [batch, friends],
      contactEmails: ['team@shared.example'],
    });

    const asMember = await contacts(member);
    const asPoster = await contacts(poster);

    expect(asMember.companies[0]?.jobs[0]?.communities).toEqual([{ id: batch, name: 'Batch 2027' }]);
    expect(asPoster.companies[0]?.jobs[0]).toEqual({
      id: jobId,
      title: 'Both communities',
      visibility: 'COMMUNITY',
      communities: [
        { id: batch, name: 'Batch 2027' },
        { id: friends, name: 'Friends' },
      ],
    });
  });

  it('removes the contacts after the job is deleted', async () => {
    const jobId = await createJob(poster, {
      title: 'Deleted Role',
      contactEmails: ['gone@acme.example'],
    });
    expect((await contacts(outsider)).companies).toHaveLength(1);

    expect((await poster.delete(`/api/jobs/${jobId}`)).status).toBe(200);

    expect((await contacts(outsider)).companies).toEqual([]);
    expect((await contacts(poster)).companies).toEqual([]);
  });

  it('removes the contacts for others after the job is made private', async () => {
    const jobId = await createJob(poster, {
      title: 'Going private',
      contactEmails: ['gone@acme.example'],
    });
    expect((await contacts(member)).companies).toHaveLength(1);

    expect((await poster.patch(`/api/jobs/${jobId}`).send({ visibility: 'PRIVATE' })).status).toBe(200);

    expect((await contacts(member)).companies).toEqual([]);
    expect((await contacts(poster)).companies).toHaveLength(1);
  });

  it('removes the contacts for members after the job is taken out of the community', async () => {
    const batch = await createCommunity(admin, 'Batch 2027');
    await addMember(batch, 'poster');
    await addMember(batch, 'member');
    const jobId = await createJob(poster, {
      title: 'Removed Role',
      visibility: 'COMMUNITY',
      communityIds: [batch],
      contactEmails: ['team@shared.example'],
    });
    expect((await contacts(member)).companies).toHaveLength(1);

    const removed = await admin.delete(`/api/communities/${batch}/jobs/${jobId}`);
    expect(removed.status).toBe(200);

    expect((await contacts(member)).companies).toEqual([]);
    expect((await contacts(poster)).companies).toHaveLength(1);
  });
});

describe('GET /api/contacts grouping and merging', () => {
  it('a person who sees only one of a company’s jobs gets only that job’s contacts, title and count', async () => {
    const publicId = await createJob(poster, {
      title: 'Public role',
      company: 'Acme',
      contactEmails: ['public@acme.example'],
      contactPhones: ['9000000001'],
    });
    await createJob(poster, {
      title: 'Private role',
      company: 'Acme',
      visibility: 'PRIVATE',
      contactEmails: ['private@acme.example'],
      contactPhones: ['9000000002'],
    });

    expect(await contacts(outsider)).toEqual({
      companies: [
        {
          company: 'Acme',
          emails: ['public@acme.example'],
          phones: ['9000000001'],
          jobs: [{ id: publicId, title: 'Public role', visibility: 'PUBLIC', communities: [] }],
          jobCount: 1,
        },
      ],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });

    const all = await contacts(poster);
    const company = all.companies[0];
    expect(company?.company).toBe('Acme');
    expect(company?.jobCount).toBe(2);
    expect([...(company?.emails ?? [])].sort()).toEqual(['private@acme.example', 'public@acme.example']);
    expect([...(company?.phones ?? [])].sort()).toEqual(['9000000001', '9000000002']);
    expect(JSON.stringify(await contacts(outsider))).not.toContain('private@acme.example');
    expect(JSON.stringify(await contacts(outsider))).not.toContain('9000000002');
  });

  it('groups names ignoring case and repeated whitespace, names from the newest job, newest first, without duplicate phones', async () => {
    const oldId = await createJob(poster, {
      title: 'Old role',
      company: '  acme   technologies ',
      contactEmails: ['old@acme.example', 'shared@acme.example'],
      contactPhones: ['+91-98765-43210', '9000000009'],
    });
    const newId = await createJob(poster, {
      title: 'New role',
      company: 'Acme Technologies',
      contactEmails: ['new@acme.example', 'shared@acme.example'],
      contactPhones: ['+91 98765 43210', '9000000008'],
    });
    await setCreatedAt(oldId, new Date('2026-01-01T00:00:00.000Z'));
    await setCreatedAt(newId, new Date('2026-06-01T00:00:00.000Z'));

    const result = await contacts(outsider);

    expect(result.companies).toEqual([
      {
        company: 'Acme Technologies',
        emails: ['new@acme.example', 'shared@acme.example', 'old@acme.example'],
        phones: ['+91 98765 43210', '9000000008', '9000000009'],
        jobs: [
          { id: newId, title: 'New role', visibility: 'PUBLIC', communities: [] },
          { id: oldId, title: 'Old role', visibility: 'PUBLIC', communities: [] },
        ],
        jobCount: 2,
      },
    ]);
  });

  it('lists the three newest jobs but counts all and merges contacts from all of them', async () => {
    const ids: string[] = [];
    for (let index = 1; index <= 4; index += 1) {
      const id = await createJob(poster, {
        title: `Job ${index}`,
        company: 'Acme',
        contactEmails: [`hr${index}@acme.example`],
        contactPhones: [`900000000${index}`],
      });
      await setCreatedAt(id, new Date(2026, 0, index));
      ids.push(id);
    }

    const result = await contacts(outsider);

    expect(result.companies[0]?.jobCount).toBe(4);
    expect(result.companies[0]?.jobs.map((job) => job.title)).toEqual(['Job 4', 'Job 3', 'Job 2']);
    expect(result.companies[0]?.jobs).toHaveLength(3);
    expect(result.companies[0]?.emails).toEqual([
      'hr4@acme.example',
      'hr3@acme.example',
      'hr2@acme.example',
      'hr1@acme.example',
    ]);
    expect(result.companies[0]?.phones).toEqual(['9000000004', '9000000003', '9000000002', '9000000001']);
  });

  it('orders companies by name ignoring case, paginates and counts companies', async () => {
    for (const company of ['zeta', 'Alpha', 'beta']) {
      await createJob(poster, {
        title: `${company} role`,
        company,
        contactEmails: [`hr@${company.toLowerCase()}.example`],
      });
    }

    expect((await contacts(outsider)).companies.map((row) => row.company)).toEqual([
      'Alpha',
      'beta',
      'zeta',
    ]);

    const first = await contacts(outsider, { limit: 2, page: 1 });
    const second = await contacts(outsider, { limit: 2, page: 2 });
    const beyond = await contacts(outsider, { limit: 2, page: 3 });

    expect(first.companies.map((row) => row.company)).toEqual(['Alpha', 'beta']);
    expect(first.pagination).toEqual({ page: 1, limit: 2, total: 3, totalPages: 2 });
    expect(second.companies.map((row) => row.company)).toEqual(['zeta']);
    expect(second.pagination).toEqual({ page: 2, limit: 2, total: 3, totalPages: 2 });
    expect(beyond.companies).toEqual([]);
    expect(beyond.pagination).toEqual({ page: 3, limit: 2, total: 3, totalPages: 2 });
  });

  it('matches q literally, ignoring case, including regular-expression characters', async () => {
    for (const company of ['Acme (India)', 'C++ Labs', 'Regular [Co]', 'Other']) {
      await createJob(poster, {
        company,
        contactEmails: [`hr@${seq + 1}.example`],
      });
    }

    expect((await contacts(outsider, { q: 'ACME' })).companies.map((row) => row.company)).toEqual([
      'Acme (India)',
    ]);
    expect((await contacts(outsider, { q: '(' })).companies.map((row) => row.company)).toEqual([
      'Acme (India)',
    ]);
    expect((await contacts(outsider, { q: 'c++' })).companies.map((row) => row.company)).toEqual([
      'C++ Labs',
    ]);
    expect((await contacts(outsider, { q: '[' })).companies.map((row) => row.company)).toEqual([
      'Regular [Co]',
    ]);
    expect((await contacts(outsider, { q: '.*' })).companies).toEqual([]);
    expect((await contacts(outsider, { q: '  zzz  ' })).companies).toEqual([]);
  });
});
