import type request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { loginAgent, registerFakeGoogleStrategy } from '../../test/auth.js';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from '../../test/database.js';
import { Application } from '../applications/application.model.js';
import { User } from '../auth/user.model.js';
import { ExtractionTask } from '../extraction/extraction.model.js';
import { Job } from '../jobs/job.model.js';
import { CommunityMembership } from './community-membership.model.js';
import { Community } from './community.model.js';

// Jobs shared in communities, through the real app: who can see them, who can share them, and what
// happens when they, their poster or the community go away.

type Agent = ReturnType<typeof request.agent>;

interface JobBody {
  id: string;
  title: string;
  visibility: string;
  communities: { id: string; name: string }[];
  isOwner: boolean;
  application: unknown;
}

const SECRET = 'zzcommunitytoken';
const SOME_ID = '665f1c2e9b1e8a0012345678';

let app: ReturnType<typeof createApp>;
let admin: Agent;
let mod: Agent;
let poster: Agent;
let reader: Agent;
let outsider: Agent;
let batch: string;
let friends: string;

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
function errorCode(res: request.Response): string {
  return (res.body as { error: { code: string } }).error.code;
}
async function userIdOf(name: string): Promise<string> {
  return (await User.findOne({ email: `${name}@example.com` }).orFail())._id.toString();
}
async function createCommunity(agent: Agent, name: string): Promise<string> {
  const res = await agent.post('/api/communities').send({ name });
  expect(res.status).toBe(201);
  return dataOf<{ community: { id: string } }>(res).community.id;
}
/** Joining itself is covered in communities.routes.test.ts. */
async function addMember(
  communityId: string,
  name: string,
  fields: { role?: 'MODERATOR'; status?: 'PENDING' } = {},
): Promise<void> {
  await CommunityMembership.create({
    communityId,
    userId: await userIdOf(name),
    status: 'ACTIVE',
    ...fields,
  });
}
function jobIn(communityIds: string[], fields: object = {}): object {
  return {
    title: `Intern ${SECRET}`,
    company: 'Acme',
    sourceUrl: 'https://example.com/jobs/1',
    visibility: 'COMMUNITY',
    communityIds,
    ...fields,
  };
}
async function share(agent: Agent, communityIds: string[], fields: object = {}): Promise<string> {
  const res = await agent.post('/api/jobs').send(jobIn(communityIds, fields));
  expect(res.status).toBe(201);
  return dataOf<{ job: JobBody }>(res).job.id;
}
async function readJob(agent: Agent, jobId: string): Promise<JobBody> {
  const res = await agent.get(`/api/jobs/${jobId}`);
  expect(res.status).toBe(200);
  return dataOf<{ job: JobBody }>(res).job;
}
async function titlesIn(agent: Agent, communityId: string, query: object = {}): Promise<string[]> {
  const res = await agent.get(`/api/communities/${communityId}/jobs`).query(query);
  expect(res.status).toBe(200);
  return dataOf<{ jobs: JobBody[] }>(res).jobs.map((job) => job.title);
}
/** Nothing an agent can reach may show the job, and it cannot be tracked, edited or deleted. */
async function expectHidden(agent: Agent, jobId: string): Promise<void> {
  expect((await agent.get(`/api/jobs/${jobId}`)).status).toBe(404);
  expect((await agent.patch(`/api/jobs/${jobId}`).send({ title: 'X' })).status).toBe(404);
  expect((await agent.delete(`/api/jobs/${jobId}`)).status).toBe(404);
  expect((await agent.post('/api/applications').send({ jobId })).status).toBe(404);
  for (const path of [
    '/api/jobs',
    `/api/jobs?q=${SECRET}`,
    `/api/jobs/mine?q=${SECRET}`,
    '/api/jobs/mine?visibility=COMMUNITY',
    '/api/applications',
  ]) {
    const res = await agent.get(path);
    expect(res.status, path).toBe(200);
    expect(res.text, path).not.toContain(SECRET);
  }
}

beforeAll(async () => {
  await startTestDatabase();
  await Promise.all([
    User.init(),
    Job.init(),
    Application.init(),
    Community.init(),
    CommunityMembership.init(),
    ExtractionTask.init(),
  ]);
  app = createApp();
  registerFakeGoogleStrategy();
});
afterAll(stopTestDatabase);

/** `batch` has everyone but the outsider; `friends` has only its admin (the poster). */
beforeEach(async () => {
  await clearTestDatabase();
  admin = await login('admin');
  mod = await login('mod');
  poster = await login('poster');
  reader = await login('reader');
  outsider = await login('outsider');
  batch = await createCommunity(admin, 'Batch 2027');
  friends = await createCommunity(poster, 'Friends');
  await addMember(batch, 'mod', { role: 'MODERATOR' });
  await addMember(batch, 'poster');
  await addMember(batch, 'reader');
});

describe('seeing a community job', () => {
  it('lets a member read, find and bookmark it, but not edit or delete it', async () => {
    const jobId = await share(poster, [batch]);

    expect(await readJob(reader, jobId)).toMatchObject({
      visibility: 'COMMUNITY',
      communities: [{ id: batch, name: 'Batch 2027' }],
      isOwner: false,
    });
    expect((await reader.post('/api/applications').send({ jobId })).status).toBe(201);
    const listed = await reader.get(`/api/communities/${batch}/jobs`);
    expect(dataOf<{ jobs: JobBody[] }>(listed).jobs).toMatchObject([
      { id: jobId, application: { status: 'SAVED' } },
    ]);
    expect((await reader.patch(`/api/jobs/${jobId}`).send({ title: 'X' })).status).toBe(403);
    expect((await reader.delete(`/api/jobs/${jobId}`)).status).toBe(403);
  });

  it('is hidden from an outsider, a pending requester and a member of another community', async () => {
    const jobId = await share(poster, [batch]);
    await expectHidden(outsider, jobId);
    expect((await outsider.get(`/api/communities/${batch}/jobs`)).status).toBe(404);

    await addMember(batch, 'outsider', { status: 'PENDING' });
    await expectHidden(outsider, jobId);
    expect((await outsider.get(`/api/communities/${batch}/jobs`)).status).toBe(404);

    await createCommunity(outsider, 'Elsewhere');
    await expectHidden(outsider, jobId);
  });

  it('never appears in Explore, not even for a member or its poster', async () => {
    await share(poster, [batch]);
    for (const agent of [poster, reader]) {
      expect((await agent.get('/api/jobs')).text).not.toContain(SECRET);
    }
  });

  it('is hidden again from someone who leaves, whose tracker keeps their record without its content', async () => {
    const jobId = await share(poster, [batch]);
    await reader.post('/api/applications').send({ jobId });
    expect((await reader.delete(`/api/communities/${batch}/members/me`)).status).toBe(200);

    await expectHidden(reader, jobId);
    const res = await reader.get('/api/applications');
    expect(dataOf<{ applications: unknown[] }>(res).applications).toMatchObject([
      { jobId, status: 'SAVED', availability: { state: 'HIDDEN_BY_POSTER', reason: null }, job: null },
    ]);

    await addMember(batch, 'reader');
    expect((await reader.get('/api/applications')).text).toContain(SECRET);
  });

  it('names to each reader only the communities they are in, and all of them to the poster', async () => {
    const jobId = await share(poster, [batch, friends]);
    expect((await readJob(poster, jobId)).communities.map((c) => c.name)).toEqual([
      'Batch 2027',
      'Friends',
    ]);
    const res = await reader.get(`/api/jobs/${jobId}`);
    expect(dataOf<{ job: JobBody }>(res).job.communities.map((c) => c.name)).toEqual(['Batch 2027']);
    expect(res.text).not.toContain('Friends');
    expect(res.text).not.toContain(friends);
  });
});

describe('the job list of a community', () => {
  it('has only its own jobs, newest first, with search and pages', async () => {
    await share(poster, [batch], { title: 'First' });
    await share(poster, [friends], { title: 'Elsewhere' });
    await share(admin, [batch], { title: 'Second' });
    await poster.post('/api/jobs').send({ ...jobIn([]), title: 'Open', visibility: 'PUBLIC' });

    expect(await titlesIn(reader, batch)).toEqual(['Second', 'First']);
    expect(await titlesIn(reader, batch, { q: 'fir' })).toEqual(['First']);
    expect(await titlesIn(reader, batch, { limit: 1, page: 2 })).toEqual(['First']);
  });

  it('drops a job its poster deletes, makes private or makes public', async () => {
    const ids = [await share(poster, [batch]), await share(poster, [batch]), await share(poster, [batch])];
    await poster.delete(`/api/jobs/${ids[0]}`);
    await poster.patch(`/api/jobs/${ids[1]}`).send({ visibility: 'PRIVATE' });
    await poster.patch(`/api/jobs/${ids[2]}`).send({ visibility: 'PUBLIC' });

    expect(await titlesIn(reader, batch)).toEqual([]);
    expect((await reader.get(`/api/jobs/${ids[1]}`)).status).toBe(404);
    expect(await readJob(outsider, ids[2] ?? '')).toMatchObject({ visibility: 'PUBLIC', communities: [] });
    expect(await Job.countDocuments({ communityIds: { $ne: [] }, deletedAt: null })).toBe(0);
  });
});

describe('sharing', () => {
  it('follows the sharing rule of the community, and keeps what was already shared', async () => {
    await share(poster, [batch], { title: 'Before' });
    await admin.patch(`/api/communities/${batch}`).send({ sharingPolicy: 'MODERATORS' });

    const refused = await poster.post('/api/jobs').send(jobIn([batch]));
    expect(refused.status).toBe(403);
    expect(errorCode(refused)).toBe('COMMUNITY_SHARING_NOT_ALLOWED');
    await share(mod, [batch], { title: 'By mod' });
    await share(admin, [batch], { title: 'By admin' });
    expect(await titlesIn(reader, batch)).toEqual(['By admin', 'By mod', 'Before']);
  });

  it('is refused alike for a community one is not in, is waiting to join, or that does not exist', async () => {
    await addMember(batch, 'outsider', { status: 'PENDING' });
    const answers = await Promise.all(
      [friends, batch, SOME_ID].map((id) => outsider.post('/api/jobs').send(jobIn([id]))),
    );
    expect(answers.map((res) => res.status)).toEqual([403, 403, 403]);
    expect(new Set(answers.map((res) => res.text)).size).toBe(1);
    expect(await Job.countDocuments()).toBe(0);
  });

  it('is refused as a whole when one of the communities is not allowed', async () => {
    expect((await reader.post('/api/jobs').send(jobIn([batch, friends]))).status).toBe(403);
    expect(await Job.countDocuments()).toBe(0);
  });

  it.each([
    ['a community job without communities', { visibility: 'COMMUNITY' }],
    ['a community job with an empty list', { visibility: 'COMMUNITY', communityIds: [] }],
    ['a public job with communities', { visibility: 'PUBLIC', communityIds: [SOME_ID] }],
    ['communities without a visibility', { communityIds: [SOME_ID] }],
    ['an invalid id', { visibility: 'COMMUNITY', communityIds: ['nope'] }],
    [
      'more than 10 communities',
      { visibility: 'COMMUNITY', communityIds: Array.from({ length: 11 }, (_, i) => SOME_ID.slice(2) + (10 + i)) },
    ],
  ])('rejects %s, on create and on update', async (_label, fields) => {
    const job = { title: 'T', company: 'C', sourceUrl: 'https://example.com/1' };
    expect((await poster.post('/api/jobs').send({ ...job, ...fields })).status).toBe(400);
    const jobId = await share(poster, [batch]);
    expect((await poster.patch(`/api/jobs/${jobId}`).send(fields)).status).toBe(400);
    expect(await readJob(poster, jobId)).toMatchObject({ communities: [{ id: batch }] });
  });

  it('refuses an empty community list sent alone, which would leave the job shared nowhere', async () => {
    const jobId = await share(poster, [batch]);
    expect((await poster.patch(`/api/jobs/${jobId}`).send({ communityIds: [] })).status).toBe(400);
  });

  it('moves an existing job in and out of communities', async () => {
    const res = await poster.post('/api/jobs').send({ ...jobIn([]), visibility: 'PUBLIC' });
    const { id } = dataOf<{ job: JobBody }>(res).job;
    const patch = (communityIds: string[]) =>
      poster.patch(`/api/jobs/${id}`).send({ visibility: 'COMMUNITY', communityIds });

    expect((await patch([batch, batch.toUpperCase()])).status).toBe(200);
    expect((await readJob(reader, id)).communities).toHaveLength(1);
    expect((await patch([friends])).status).toBe(200);
    expect((await reader.get(`/api/jobs/${id}`)).status).toBe(404);
  });

  it('lets a poster who has left edit the job and keep it there, but not share it there again', async () => {
    const jobId = await share(poster, [batch, friends]);
    await poster.delete(`/api/communities/${batch}/members/me`);
    expect(await titlesIn(reader, batch)).toHaveLength(1); // it stays

    const patch = (fields: object) => poster.patch(`/api/jobs/${jobId}`).send(fields);
    expect((await patch({ title: 'Edited', visibility: 'COMMUNITY', communityIds: [batch, friends] })).status).toBe(200);
    expect(await titlesIn(reader, batch)).toEqual(['Edited']);
    expect((await patch({ visibility: 'COMMUNITY', communityIds: [friends] })).status).toBe(200);
    expect((await patch({ visibility: 'COMMUNITY', communityIds: [batch, friends] })).status).toBe(403);
  });

  it('works when confirming an extraction, which can be retried after a refusal', async () => {
    const task = await ExtractionTask.create({
      userId: await userIdOf('poster'),
      sourceUrl: 'https://example.com/jobs/1',
      status: 'COMPLETED',
      stage: 'COMPLETED',
      expiresAt: new Date(Date.now() + 60_000),
    });
    const confirm = (communityIds: string[]) =>
      poster
        .post(`/api/extractions/${task._id.toString()}/confirm`)
        .send({ title: 'Read', company: 'Acme', visibility: 'COMMUNITY', communityIds });

    expect((await confirm([SOME_ID])).status).toBe(403);
    expect(await Job.countDocuments()).toBe(0);
    expect((await confirm([batch])).status).toBe(201);
    expect(await titlesIn(reader, batch)).toEqual(['Read']);
  });
});

describe('removing', () => {
  it('lets a moderator, and not a member, take a job out; elsewhere it stays', async () => {
    const jobId = await share(poster, [batch, friends]);
    const path = `/api/communities/${batch}/jobs/${jobId}`;
    expect((await reader.delete(path)).status).toBe(403);
    expect((await outsider.delete(path)).status).toBe(404);

    expect((await mod.delete(path)).status).toBe(200);
    expect(await titlesIn(reader, batch)).toEqual([]);
    expect((await reader.get(`/api/jobs/${jobId}`)).status).toBe(404);
    expect(await titlesIn(poster, friends)).toHaveLength(1);
    expect((await mod.delete(path)).status).toBe(404);

    // Its last community: the job becomes private and stays with its poster.
    expect((await poster.delete(`/api/communities/${friends}/jobs/${jobId}`)).status).toBe(200);
    expect(await readJob(poster, jobId)).toMatchObject({ visibility: 'PRIVATE', communities: [] });
  });

  it('does not let a moderator reach a job that is not in their community', async () => {
    const jobId = await share(poster, [friends]);
    expect((await mod.delete(`/api/communities/${batch}/jobs/${jobId}`)).status).toBe(404);
    expect(await readJob(poster, jobId)).toMatchObject({ visibility: 'COMMUNITY' });
  });

  it('keeps the jobs of a deleted community: private, or only in the others', async () => {
    const only = await share(poster, [batch], { title: 'Only here' });
    const both = await share(poster, [batch, friends], { title: 'Both' });
    await reader.post('/api/applications').send({ jobId: only });

    expect((await admin.delete(`/api/communities/${batch}`)).status).toBe(200);
    expect(await readJob(poster, only)).toMatchObject({ visibility: 'PRIVATE', communities: [] });
    expect(await readJob(poster, both)).toMatchObject({
      visibility: 'COMMUNITY',
      communities: [{ id: friends, name: 'Friends' }],
    });
    expect((await reader.get(`/api/jobs/${only}`)).status).toBe(404);
    expect(await Application.countDocuments()).toBe(1);
  });
});

it('still reads, edits and lists a job saved before communities existed', async () => {
  const res = await poster.post('/api/jobs').send({ ...jobIn([]), visibility: 'PUBLIC' });
  const { id } = dataOf<{ job: JobBody }>(res).job;
  await Job.collection.updateMany({}, { $unset: { communityIds: '' } });

  expect(await readJob(reader, id)).toMatchObject({ communities: [] });
  expect((await reader.get('/api/jobs')).text).toContain(SECRET);
  const patch = { visibility: 'COMMUNITY', communityIds: [batch] };
  expect((await poster.patch(`/api/jobs/${id}`).send(patch)).status).toBe(200);
});
