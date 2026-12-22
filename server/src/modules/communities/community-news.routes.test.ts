import { Types } from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { loginAgent, registerFakeGoogleStrategy } from '../../test/auth.js';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from '../../test/database.js';
import { User } from '../auth/user.model.js';
import { Job } from '../jobs/job.model.js';
import { CommunityMembership } from './community-membership.model.js';
import { Community } from './community.model.js';

type Agent = ReturnType<typeof request.agent>;

interface CommunityBody {
  id: string;
  name: string;
  pictureVersion: string | null;
  jobsSeenAt: string;
  latestJob: { title: string; company: string; sharedAt: string } | null;
}
interface CommunityDetailBody {
  id: string;
  name: string;
  pictureVersion: string | null;
  jobsSeenAt: string;
}
interface JobBody {
  id: string;
  title: string;
  sharedAt: string | null;
}
interface NewJobsBody {
  total: number;
  communities: { id: string; count: number }[];
}
interface ErrorBody {
  error: { code: string };
}
interface MemberOptions {
  role?: 'MODERATOR';
  status?: 'ACTIVE' | 'PENDING';
  joinedAt?: Date | null;
}

const PAST = new Date('2020-01-01T00:00:00.000Z');

let app: ReturnType<typeof createApp>;
let admin: Agent;
let poster: Agent;
let member: Agent;
let other: Agent;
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
  return (res.body as ErrorBody).error.code;
}
async function userIdOf(name: string): Promise<string> {
  return (await User.findOne({ email: `${name}@example.com` }).orFail())._id.toString();
}
async function createCommunity(agent: Agent, name: string): Promise<string> {
  const res = await agent.post('/api/communities').send({ name });
  expect(res.status).toBe(201);
  return dataOf<{ community: CommunityBody }>(res).community.id;
}
async function addMember(
  communityId: string,
  name: string,
  options: MemberOptions = {},
): Promise<void> {
  await CommunityMembership.create({
    communityId,
    userId: await userIdOf(name),
    status: options.status ?? 'ACTIVE',
    ...(options.role !== undefined && { role: options.role }),
    ...(options.joinedAt !== undefined && { joinedAt: options.joinedAt }),
  });
}
function jobFields(communityIds: string[], fields: object = {}): object {
  return {
    title: 'Role',
    company: 'Acme',
    sourceUrl: 'https://example.com/jobs/1',
    visibility: 'COMMUNITY',
    communityIds,
    ...fields,
  };
}
async function share(agent: Agent, communityIds: string[], fields: object = {}): Promise<string> {
  const res = await agent.post('/api/jobs').send(jobFields(communityIds, fields));
  expect(res.status).toBe(201);
  return dataOf<{ job: { id: string } }>(res).job.id;
}
async function createPrivate(agent: Agent, title: string): Promise<string> {
  const res = await agent.post('/api/jobs').send({
    title,
    company: 'Acme',
    sourceUrl: 'https://example.com/jobs/private',
    visibility: 'PRIVATE',
  });
  expect(res.status).toBe(201);
  return dataOf<{ job: { id: string } }>(res).job.id;
}
async function newJobs(agent: Agent): Promise<NewJobsBody> {
  const res = await agent.get('/api/communities/new-jobs');
  expect(res.status).toBe(200);
  return dataOf<NewJobsBody>(res);
}
async function jobsIn(agent: Agent, communityId: string, query: object = {}): Promise<JobBody[]> {
  const res = await agent.get(`/api/communities/${communityId}/jobs`).query(query);
  expect(res.status).toBe(200);
  return dataOf<{ jobs: JobBody[] }>(res).jobs;
}
async function communitiesOf(agent: Agent): Promise<CommunityBody[]> {
  const res = await agent.get('/api/communities');
  expect(res.status).toBe(200);
  return dataOf<{ communities: CommunityBody[] }>(res).communities;
}
async function detailOf(agent: Agent, communityId: string): Promise<CommunityDetailBody> {
  const res = await agent.get(`/api/communities/${communityId}`);
  expect(res.status).toBe(200);
  return dataOf<{ community: CommunityDetailBody }>(res).community;
}
function markSeen(agent: Agent, communityId: string, body: object): request.Test {
  return agent.post(`/api/communities/${communityId}/jobs/seen`).send(body);
}
async function markSeenAt(agent: Agent, communityId: string, upTo: Date): Promise<string> {
  const res = await markSeen(agent, communityId, { upTo: upTo.toISOString() });
  expect(res.status).toBe(200);
  return dataOf<{ jobsSeenAt: string }>(res).jobsSeenAt;
}
async function setSharedAt(jobId: string, communityId: string, at: Date): Promise<void> {
  const job = await Job.findById(jobId).orFail();
  const shares = job.communityShares.map((share) => ({
    communityId: share.communityId,
    sharedAt: share.communityId.toString() === communityId ? at : share.sharedAt,
  }));
  await Job.updateOne({ _id: jobId }, { $set: { communityShares: shares } });
}
async function seedLegacy(
  communityId: string,
  createdBy: string,
  fields: { title: string; createdAt: Date },
): Promise<string> {
  const userId = await userIdOf(createdBy);
  const job = await Job.create({
    title: fields.title,
    company: 'Acme',
    sourceUrl: 'https://example.com/jobs/legacy',
    visibility: 'COMMUNITY',
    communityIds: [communityId],
    createdBy: userId,
    createdAt: fields.createdAt,
  });
  await Job.collection.updateOne(
    { _id: job._id },
    { $set: { createdAt: fields.createdAt }, $unset: { communityShares: '' } },
  );
  return job.id;
}

beforeAll(async () => {
  await startTestDatabase();
  await Promise.all([User.init(), Job.init(), Community.init(), CommunityMembership.init()]);
  app = createApp();
  registerFakeGoogleStrategy();
});
afterAll(stopTestDatabase);

/** `batch` has everyone except the outsider; `friends` has the poster and member. */
beforeEach(async () => {
  await clearTestDatabase();
  admin = await login('admin');
  poster = await login('poster');
  member = await login('member');
  other = await login('other');
  outsider = await login('outsider');
  batch = await createCommunity(admin, 'Batch 2027');
  friends = await createCommunity(admin, 'Friends');
  await addMember(batch, 'poster', { joinedAt: PAST });
  await addMember(batch, 'member', { joinedAt: PAST });
  await addMember(batch, 'other', { joinedAt: PAST });
  await addMember(friends, 'poster', { joinedAt: PAST });
  await addMember(friends, 'member', { joinedAt: PAST });
});

describe('new job counts', () => {
  it('requires a session', async () => {
    expect((await request(app).get('/api/communities/new-jobs')).status).toBe(401);
    const seen = await request(app)
      .post(`/api/communities/${batch}/jobs/seen`)
      .send({ upTo: new Date().toISOString() });
    expect(seen.status).toBe(401);
    expect(errorCode(seen)).toBe('UNAUTHORIZED');
  });

  it('counts other people’s shares after joining and not the caller’s own', async () => {
    await share(poster, [batch], { title: 'By poster' });

    expect(await newJobs(member)).toEqual({ total: 1, communities: [{ id: batch, count: 1 }] });
    expect(await newJobs(poster)).toEqual({ total: 0, communities: [] });
  });

  it('counts a job in two communities in each, and makes the total their sum', async () => {
    await share(poster, [batch, friends], { title: 'Both' });
    await share(other, [batch], { title: 'Batch only' });

    const counts = await newJobs(member);

    expect(counts.total).toBe(3);
    expect(counts.communities).toHaveLength(2);
    expect(Object.fromEntries(counts.communities.map((item) => [item.id, item.count]))).toEqual({
      [batch]: 2,
      [friends]: 1,
    });
  });

  it('does not count a job shared before the member joined, or exactly at join time', async () => {
    const jobId = await share(poster, [batch]);
    await setSharedAt(jobId, batch, new Date('2019-01-01T00:00:00.000Z'));
    expect(await newJobs(member)).toEqual({ total: 0, communities: [] });

    await setSharedAt(jobId, batch, PAST);
    expect(await newJobs(member)).toEqual({ total: 0, communities: [] });
  });

  it('counts an old private job shared today and puts it first with today’s share time', async () => {
    const earlierId = await share(other, [batch], { title: 'Earlier' });
    await setSharedAt(earlierId, batch, new Date(Date.now() - 60 * 60 * 1000));

    const oldPrivateId = await createPrivate(poster, 'Old private');
    await Job.collection.updateOne(
      { _id: new Types.ObjectId(oldPrivateId) },
      { $set: { createdAt: new Date('2019-05-01T00:00:00.000Z') } },
    );

    const beforeShare = new Date();
    const patch = await poster
      .patch(`/api/jobs/${oldPrivateId}`)
      .send({ visibility: 'COMMUNITY', communityIds: [batch] });
    expect(patch.status).toBe(200);

    expect((await newJobs(member)).total).toBe(2);
    const jobs = await jobsIn(member, batch);
    expect(jobs.map((job) => job.id)).toEqual([oldPrivateId, earlierId]);
    const oldShareTime = new Date(jobs[0]?.sharedAt ?? '');
    const earlierShareTime = new Date(jobs[1]?.sharedAt ?? '');
    expect(oldShareTime.getTime()).toBeGreaterThanOrEqual(beforeShare.getTime());
    expect(oldShareTime.getTime()).toBeGreaterThan(earlierShareTime.getTime());

    const batchView = (await communitiesOf(member)).find((item) => item.id === batch);
    expect(batchView?.latestJob?.title).toBe('Old private');
    expect(new Date(batchView?.latestJob?.sharedAt ?? '').getTime()).toBe(oldShareTime.getTime());
  });

  it('keeps the share time when a shared job is edited, so it does not become new again', async () => {
    const jobId = await share(poster, [batch], { title: 'Original' });
    const [listed] = await jobsIn(member, batch);
    const sharedAt = new Date(listed?.sharedAt ?? '');
    expect(await markSeenAt(member, batch, sharedAt)).toBe(sharedAt.toISOString());
    expect((await newJobs(member)).total).toBe(0);

    expect((await poster.patch(`/api/jobs/${jobId}`).send({ title: 'Edited' })).status).toBe(200);
    const withVisibility = await poster
      .patch(`/api/jobs/${jobId}`)
      .send({ title: 'Edited again', visibility: 'COMMUNITY', communityIds: [batch] });
    expect(withVisibility.status).toBe(200);

    const stored = await Job.findById(jobId).orFail();
    expect(stored.communityShares).toHaveLength(1);
    expect(stored.communityShares[0]?.communityId.toString()).toBe(batch);
    expect(stored.communityShares[0]?.sharedAt.toISOString()).toBe(sharedAt.toISOString());
    expect(await newJobs(member)).toEqual({ total: 0, communities: [] });
  });

  it('gives a job a new share time when it is removed and shared again', async () => {
    const jobId = await share(poster, [batch], { title: 'Comeback' });
    const oldSharedAt = new Date(Date.now() - 60 * 1000);
    await setSharedAt(jobId, batch, oldSharedAt);
    expect(await markSeenAt(member, batch, oldSharedAt)).toBe(oldSharedAt.toISOString());
    expect((await newJobs(member)).total).toBe(0);

    expect((await admin.delete(`/api/communities/${batch}/jobs/${jobId}`)).status).toBe(200);
    expect((await Job.findById(jobId).orFail()).communityShares).toHaveLength(0);

    const reshared = await poster
      .patch(`/api/jobs/${jobId}`)
      .send({ visibility: 'COMMUNITY', communityIds: [batch] });
    expect(reshared.status).toBe(200);
    const stored = await Job.findById(jobId).orFail();
    expect(stored.communityShares).toHaveLength(1);
    const newSharedAt = stored.communityShares[0]?.sharedAt ?? new Date(0);
    expect(newSharedAt.getTime()).toBeGreaterThan(oldSharedAt.getTime());
    expect(await newJobs(member)).toEqual({ total: 1, communities: [{ id: batch, count: 1 }] });
  });

  it('stops counting deleted, removed and made-private jobs', async () => {
    const deletedId = await share(poster, [batch], { title: 'Deleted' });
    const removedId = await share(poster, [batch], { title: 'Removed' });
    const privateId = await share(poster, [batch], { title: 'Private' });
    expect((await newJobs(member)).total).toBe(3);

    expect((await poster.delete(`/api/jobs/${deletedId}`)).status).toBe(200);
    expect((await newJobs(member)).total).toBe(2);

    expect((await admin.delete(`/api/communities/${batch}/jobs/${removedId}`)).status).toBe(200);
    expect((await newJobs(member)).total).toBe(1);

    const madePrivate = await poster.patch(`/api/jobs/${privateId}`).send({ visibility: 'PRIVATE' });
    expect(madePrivate.status).toBe(200);
    expect((await Job.findById(privateId).orFail()).communityShares).toHaveLength(0);
    expect(await newJobs(member)).toEqual({ total: 0, communities: [] });
  });

  it('never counts jobs without communityShares, lists them with sharedAt null in createdAt order, and uses createdAt for latestJob', async () => {
    const older = await seedLegacy(batch, 'poster', {
      title: 'Legacy older',
      createdAt: new Date('2025-01-01T00:00:00.000Z'),
    });
    const newer = await seedLegacy(batch, 'poster', {
      title: 'Legacy newer',
      createdAt: new Date('2025-06-01T00:00:00.000Z'),
    });

    expect(await newJobs(member)).toEqual({ total: 0, communities: [] });
    const jobs = await jobsIn(member, batch);
    expect(jobs.map((job) => [job.id, job.sharedAt])).toEqual([
      [newer, null],
      [older, null],
    ]);

    const batchView = (await communitiesOf(member)).find((item) => item.id === batch);
    expect(batchView?.latestJob).toEqual({
      title: 'Legacy newer',
      company: 'Acme',
      sharedAt: '2025-06-01T00:00:00.000Z',
    });
  });
});

describe('latestJob and the community view', () => {
  it('shows latestJob only in the communities list, with none, own and removed jobs', async () => {
    const before = await communitiesOf(member);
    expect(before.length).toBeGreaterThanOrEqual(2);
    expect(before.every((item) => item.latestJob === null)).toBe(true);

    const detail = await detailOf(member, batch);
    expect(detail).not.toHaveProperty('latestJob');
    expect(detail.pictureVersion).toBeNull();
    expect(detail.jobsSeenAt).toBe(PAST.toISOString());

    const sharedId = await share(poster, [batch], { title: 'From poster', company: 'Acme' });
    const sharedAt = new Date(Date.now() - 60 * 1000);
    await setSharedAt(sharedId, batch, sharedAt);

    const ownId = await share(member, [batch], { title: 'Own job', company: 'Own Co' });
    const ownSharedAt = new Date(Date.now() - 30 * 1000);
    await setSharedAt(ownId, batch, ownSharedAt);

    let batchView = (await communitiesOf(member)).find((item) => item.id === batch);
    expect(batchView?.latestJob).toEqual({
      title: 'Own job',
      company: 'Own Co',
      sharedAt: ownSharedAt.toISOString(),
    });

    expect((await admin.delete(`/api/communities/${batch}/jobs/${ownId}`)).status).toBe(200);
    batchView = (await communitiesOf(member)).find((item) => item.id === batch);
    expect(batchView?.latestJob).toEqual({
      title: 'From poster',
      company: 'Acme',
      sharedAt: sharedAt.toISOString(),
    });

    expect((await poster.delete(`/api/jobs/${sharedId}`)).status).toBe(200);
    batchView = (await communitiesOf(member)).find((item) => item.id === batch);
    expect(batchView?.latestJob).toBeNull();
  });

  it('adds pictureVersion and jobsSeenAt to the community returned by create and update', async () => {
    const createdRes = await admin.post('/api/communities').send({ name: 'Fresh' });
    expect(createdRes.status).toBe(201);
    const created = dataOf<{ community: CommunityDetailBody }>(createdRes).community;
    expect(created.pictureVersion).toBeNull();
    expect(Number.isNaN(new Date(created.jobsSeenAt).getTime())).toBe(false);

    const updatedRes = await admin.patch(`/api/communities/${batch}`).send({ description: 'Updated' });
    expect(updatedRes.status).toBe(200);
    const updated = dataOf<{ community: CommunityDetailBody }>(updatedRes).community;
    expect(updated.pictureVersion).toBeNull();
    expect(Number.isNaN(new Date(updated.jobsSeenAt).getTime())).toBe(false);
    expect(updated).not.toHaveProperty('latestJob');
  });
});

describe('marking jobs seen', () => {
  it('clears only the chosen community and only for that person', async () => {
    await share(poster, [batch, friends], { title: 'Both' });
    const jobs = await jobsIn(member, batch);
    const newest = jobs[0]?.sharedAt ?? '';
    expect(new Date(newest).getTime()).toBeGreaterThan(PAST.getTime());

    const response = await markSeen(member, batch, { upTo: newest });
    expect(response.status).toBe(200);
    expect(dataOf<{ jobsSeenAt: string }>(response).jobsSeenAt).toBe(newest);

    const counts = await newJobs(member);
    expect(counts).toEqual({ total: 1, communities: [{ id: friends, count: 1 }] });
    expect(await newJobs(other)).toEqual({ total: 1, communities: [{ id: batch, count: 1 }] });

    const list = await communitiesOf(member);
    expect(list.find((item) => item.id === batch)?.jobsSeenAt).toBe(newest);
    expect(list.find((item) => item.id === friends)?.jobsSeenAt).toBe(PAST.toISOString());
  });

  it('never moves seen time backwards and caps a future time so later shares still count', async () => {
    expect(await markSeenAt(member, batch, new Date('2019-01-01T00:00:00.000Z'))).toBe(
      PAST.toISOString(),
    );

    const firstId = await share(poster, [batch], { title: 'First' });
    const firstListed = (await jobsIn(member, batch)).find((job) => job.id === firstId);
    const firstSharedAt = new Date(firstListed?.sharedAt ?? '');
    expect(await markSeenAt(member, batch, firstSharedAt)).toBe(firstSharedAt.toISOString());

    expect(await markSeenAt(member, batch, new Date('2019-06-01T00:00:00.000Z'))).toBe(
      firstSharedAt.toISOString(),
    );

    const beforeCap = Date.now();
    const future = new Date(beforeCap + 24 * 60 * 60 * 1000);
    const cappedIso = await markSeenAt(member, batch, future);
    const capped = new Date(cappedIso);
    expect(capped.getTime()).toBeGreaterThanOrEqual(beforeCap);
    expect(capped.getTime()).toBeLessThanOrEqual(Date.now());
    expect(capped.getTime()).toBeLessThan(future.getTime());
    expect((await communitiesOf(member)).find((item) => item.id === batch)?.jobsSeenAt).toBe(
      cappedIso,
    );

    await new Promise((resolve) => setTimeout(resolve, 5));
    await share(poster, [batch], { title: 'Later' });
    expect(await newJobs(member)).toEqual({ total: 1, communities: [{ id: batch, count: 1 }] });
  });

  it('shows no counts to pending requesters and outsiders, and gives them 404 on seen', async () => {
    const pending = await login('pending');
    await addMember(batch, 'pending', { status: 'PENDING' });
    await share(poster, [batch]);

    for (const agent of [outsider, pending]) {
      expect(await newJobs(agent)).toEqual({ total: 0, communities: [] });
      const res = await markSeen(agent, batch, { upTo: new Date().toISOString() });
      expect(res.status).toBe(404);
      expect(errorCode(res)).toBe('NOT_FOUND');
    }
    expect(await newJobs(member)).toEqual({ total: 1, communities: [{ id: batch, count: 1 }] });
  });

  it('validates the seen body strictly', async () => {
    for (const body of [
      {},
      { upTo: 'not-a-date' },
      { upTo: new Date().toISOString(), extra: true },
    ]) {
      const res = await markSeen(member, batch, body);
      expect(res.status).toBe(400);
      expect(errorCode(res)).toBe('VALIDATION_ERROR');
    }
  });
});
