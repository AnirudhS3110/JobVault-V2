import mongoose from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from '../../test/database.js';
import { AppError } from '../../utils/app-error.js';
import { User } from '../auth/user.model.js';
import { Job, type IJob } from '../jobs/job.model.js';
import { deleteJob, getJob, listExploreJobs, updateJob } from '../jobs/jobs.service.js';
import { Application } from './application.model.js';
import {
  createApplication,
  deleteApplication,
  getApplication,
  listApplications,
  updateApplication,
} from './applications.service.js';

const listQuery = { page: 1, limit: 50 };
const exploreQuery = { q: undefined, page: 1, limit: 20, openOnly: false, sort: 'newest' as const };

let alice: string;
let bob: string;

async function makeUser(name: string): Promise<string> {
  const user = await User.create({
    googleId: `google-${name}`,
    email: `${name}@example.com`,
    name,
    profilePicture: `https://example.com/${name}.png`,
  });
  return user.id;
}

async function seedJob(createdBy: string, overrides: Partial<IJob> = {}) {
  return Job.create({
    title: 'Backend Engineer',
    company: 'Acme',
    description: 'Build APIs',
    sourceUrl: 'https://example.com/jobs/1',
    visibility: 'PUBLIC',
    createdBy,
    ...overrides,
  });
}

async function track(userId: string, jobId: string) {
  return (await createApplication(userId, { jobId })).application;
}

async function expectAppError(promise: Promise<unknown>, statusCode: number, code: string) {
  const err: unknown = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(AppError);
  expect(err).toMatchObject({ statusCode, code });
}

beforeAll(async () => {
  await startTestDatabase();
  await Promise.all([User.init(), Job.init(), Application.init()]);
});
afterAll(stopTestDatabase);
beforeEach(async () => {
  await clearTestDatabase();
  alice = await makeUser('alice');
  bob = await makeUser('bob');
});

describe('createApplication (bookmark)', () => {
  it('creates a SAVED application for the caller with the job attached', async () => {
    const job = await seedJob(alice);

    const { application, created } = await createApplication(bob, { jobId: job.id });

    expect(created).toBe(true);
    expect(application).toMatchObject({
      jobId: job.id,
      status: 'SAVED',
      appliedAt: null,
      notes: null,
      availability: { state: 'AVAILABLE', reason: null },
    });
    expect(application.savedAt).toEqual(application.statusUpdatedAt);
    expect(application.job).toMatchObject({ id: job.id, title: 'Backend Engineer', description: 'Build APIs' });
    expect(application.job?.application).toEqual({ id: application.id, status: 'SAVED' });
    expect(application).not.toHaveProperty('userId');
    expect((await Application.findById(application.id))?.userId.toString()).toBe(bob);
  });

  it('is idempotent: saving again returns the same record and changes nothing', async () => {
    const job = await seedJob(alice);
    const first = await createApplication(bob, { jobId: job.id });
    await updateApplication(bob, first.application.id, { notes: 'keep me' });
    const before = await Application.findById(first.application.id).lean();

    const second = await createApplication(bob, { jobId: job.id });

    expect(second.created).toBe(false);
    expect(second.application.id).toBe(first.application.id);
    expect(second.application.notes).toBe('keep me');
    expect(await Application.countDocuments()).toBe(1);
    expect(await Application.findById(first.application.id).lean()).toEqual(before);
  });

  it('creates one record when the same save arrives many times at once', async () => {
    const job = await seedJob(alice);

    const results = await Promise.all(
      Array.from({ length: 8 }, () => createApplication(bob, { jobId: job.id })),
    );

    expect(await Application.countDocuments()).toBe(1);
    expect(new Set(results.map((result) => result.application.id)).size).toBe(1);
    expect(results.filter((result) => result.created)).toHaveLength(1);
  });

  it('lets a user save their own PRIVATE job', async () => {
    const job = await seedJob(alice, { visibility: 'PRIVATE' });

    const { application } = await createApplication(alice, { jobId: job.id });

    expect(application.availability.state).toBe('AVAILABLE');
    expect(application.job?.id).toBe(job.id);
  });

  it('refuses a PRIVATE job that belongs to someone else, as if it did not exist', async () => {
    const job = await seedJob(alice, { visibility: 'PRIVATE' });

    await expectAppError(createApplication(bob, { jobId: job.id }), 404, 'NOT_FOUND');

    expect(await Application.countDocuments()).toBe(0);
  });

  it('refuses a soft-deleted job and a job that does not exist', async () => {
    const job = await seedJob(alice);
    await deleteJob(alice, job.id);

    await expectAppError(createApplication(bob, { jobId: job.id }), 404, 'NOT_FOUND');
    await expectAppError(
      createApplication(bob, { jobId: new mongoose.Types.ObjectId().toString() }),
      404,
      'NOT_FOUND',
    );
    expect(await Application.countDocuments()).toBe(0);
  });

  it('lets two users track the same job independently, and never gives the job a status', async () => {
    const job = await seedJob(alice);
    const a = await track(alice, job.id);
    const b = await track(bob, job.id);

    await updateApplication(bob, b.id, { status: 'INTERVIEW' });

    expect((await getApplication(alice, a.id)).status).toBe('SAVED');
    expect((await getApplication(bob, b.id)).status).toBe('INTERVIEW');
    const stored = await Job.findById(job.id).lean();
    expect(stored).not.toHaveProperty('status');
    expect(stored).not.toHaveProperty('notes');
  });

  it('leaves a record but no content when the job is made PRIVATE right after it was saved', async () => {
    // This is also the outcome of a save that wins a race against "make private".
    const job = await seedJob(alice);
    await track(bob, job.id);
    await updateJob(alice, job.id, { visibility: 'PRIVATE' });

    const { jobs } = await listExploreJobs(bob, exploreQuery);
    const [only] = (await listApplications(bob, listQuery)).applications;

    expect(jobs).toHaveLength(0);
    expect(only?.availability.state).toBe('HIDDEN_BY_POSTER');
    expect(only?.job).toBeNull();
  });
});

describe('listApplications', () => {
  it('returns only the caller’s applications, most recently changed first', async () => {
    const [j1, j2, j3] = await Promise.all([seedJob(alice), seedJob(alice), seedJob(alice)]);
    const a1 = await track(bob, j1.id);
    const a2 = await track(bob, j2.id);
    await track(alice, j3.id);
    await updateApplication(bob, a1.id, { status: 'APPLIED' });

    const result = await listApplications(bob, listQuery);

    expect(result.applications.map((application) => application.id)).toEqual([a1.id, a2.id]);
    expect(result.pagination).toEqual({ page: 1, limit: 50, total: 2, totalPages: 1 });
    expect((await listApplications(alice, listQuery)).applications).toHaveLength(1);
  });

  it('filters by status and paginates without gaps or repeats', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 5; i += 1) {
      const job = await seedJob(alice, { title: `Job ${i}` });
      ids.push((await track(bob, job.id)).id);
    }
    await updateApplication(bob, ids[0] as string, { status: 'OFFER' });

    const offers = await listApplications(bob, { ...listQuery, status: 'OFFER' });
    const pages = [
      await listApplications(bob, { page: 1, limit: 2 }),
      await listApplications(bob, { page: 2, limit: 2 }),
      await listApplications(bob, { page: 3, limit: 2 }),
    ];

    expect(offers.applications.map((application) => application.id)).toEqual([ids[0]]);
    expect(offers.pagination.total).toBe(1);
    const seen = pages.flatMap((page) => page.applications.map((application) => application.id));
    expect(seen).toHaveLength(5);
    expect(new Set(seen).size).toBe(5);
    expect(pages[0]?.pagination.totalPages).toBe(3);
    expect((await listApplications(bob, { page: 9, limit: 2 })).applications).toEqual([]);
  });

  it('leaves the description out of list items', async () => {
    const job = await seedJob(alice);
    await track(bob, job.id);

    const [item] = (await listApplications(bob, listQuery)).applications;

    expect(item?.job).toBeTruthy();
    expect(item?.job).not.toHaveProperty('description');
  });

  it('returns an empty list for a user with no applications', async () => {
    expect((await listApplications(bob, listQuery)).applications).toEqual([]);
  });
});

describe('getApplication', () => {
  it('returns the caller’s record with the full job', async () => {
    const job = await seedJob(alice);
    const saved = await track(bob, job.id);

    const found = await getApplication(bob, saved.id);

    expect(found.id).toBe(saved.id);
    expect(found.job?.description).toBe('Build APIs');
  });

  it('answers 404 for someone else’s record and for a missing one', async () => {
    const job = await seedJob(alice);
    const saved = await track(bob, job.id);

    await expectAppError(getApplication(alice, saved.id), 404, 'NOT_FOUND');
    await expectAppError(
      getApplication(bob, new mongoose.Types.ObjectId().toString()),
      404,
      'NOT_FOUND',
    );
  });
});

describe('updateApplication', () => {
  it('changes the status and moves statusUpdatedAt', async () => {
    const job = await seedJob(alice);
    const saved = await track(bob, job.id);
    await new Promise((resolve) => setTimeout(resolve, 5));

    const updated = await updateApplication(bob, saved.id, { status: 'ASSESSMENT' });

    expect(updated.status).toBe('ASSESSMENT');
    expect(updated.statusUpdatedAt.getTime()).toBeGreaterThan(saved.statusUpdatedAt.getTime());
    expect(updated.savedAt).toEqual(saved.savedAt);
    expect(updated.appliedAt).toBeNull();
  });

  it('allows any status to move to any other', async () => {
    const job = await seedJob(alice);
    const saved = await track(bob, job.id);

    for (const status of ['OFFER', 'SAVED', 'REJECTED', 'APPLIED', 'WITHDRAWN', 'INTERVIEW'] as const) {
      expect((await updateApplication(bob, saved.id, { status })).status).toBe(status);
    }
  });

  it('leaves statusUpdatedAt alone when only notes change or the status is the same', async () => {
    const job = await seedJob(alice);
    const saved = await track(bob, job.id);
    await new Promise((resolve) => setTimeout(resolve, 5));

    const noted = await updateApplication(bob, saved.id, { notes: 'Recruiter: Sam', status: 'SAVED' });

    expect(noted.notes).toBe('Recruiter: Sam');
    expect(noted.statusUpdatedAt).toEqual(saved.statusUpdatedAt);
  });

  it('stamps appliedAt on the first move to APPLIED, then keeps it', async () => {
    const job = await seedJob(alice);
    const saved = await track(bob, job.id);

    const applied = await updateApplication(bob, saved.id, { status: 'APPLIED' });
    const firstStamp = applied.appliedAt;
    await new Promise((resolve) => setTimeout(resolve, 5));
    await updateApplication(bob, saved.id, { status: 'INTERVIEW' });
    const back = await updateApplication(bob, saved.id, { status: 'SAVED' });
    const again = await updateApplication(bob, saved.id, { status: 'APPLIED' });

    expect(firstStamp).toBeInstanceOf(Date);
    expect(back.appliedAt).toEqual(firstStamp);
    expect(again.appliedAt).toEqual(firstStamp);
  });

  it('uses an explicit appliedAt instead of now, and lets the user clear it', async () => {
    const job = await seedJob(alice);
    const saved = await track(bob, job.id);
    const day = new Date('2026-11-20');

    const applied = await updateApplication(bob, saved.id, { status: 'APPLIED', appliedAt: day });
    const cleared = await updateApplication(bob, saved.id, { appliedAt: null });

    expect(applied.appliedAt).toEqual(day);
    expect(cleared.appliedAt).toBeNull();
    expect(cleared.status).toBe('APPLIED');
  });

  it('does not invent appliedAt for statuses other than APPLIED', async () => {
    const job = await seedJob(alice);
    const saved = await track(bob, job.id);

    const moved = await updateApplication(bob, saved.id, { status: 'INTERVIEW' });

    expect(moved.appliedAt).toBeNull();
  });

  it('stores notes trimmed and clears them with null', async () => {
    const job = await seedJob(alice);
    const saved = await track(bob, job.id);

    expect((await updateApplication(bob, saved.id, { notes: 'call Monday' })).notes).toBe('call Monday');
    expect((await updateApplication(bob, saved.id, { notes: null })).notes).toBeNull();
  });

  it('refuses to touch another user’s record and leaves it unchanged', async () => {
    const job = await seedJob(alice);
    const saved = await track(bob, job.id);

    await expectAppError(updateApplication(alice, saved.id, { status: 'OFFER', notes: 'mine now' }), 404, 'NOT_FOUND');

    const stored = await Application.findById(saved.id).lean();
    expect(stored).toMatchObject({ status: 'SAVED', notes: null });
  });

  it('keeps working after the job is hidden or removed, so history stays editable', async () => {
    const job = await seedJob(alice);
    const saved = await track(bob, job.id);
    await deleteJob(alice, job.id, 'FAKE_OR_MISLEADING');

    const updated = await updateApplication(bob, saved.id, { status: 'WITHDRAWN', notes: 'dropped' });

    expect(updated).toMatchObject({ status: 'WITHDRAWN', notes: 'dropped' });
    expect(updated.availability.state).toBe('REMOVED');
  });
});

describe('deleteApplication', () => {
  it('removes the caller’s record whatever its status, and leaves the job and other users alone', async () => {
    const job = await seedJob(alice);
    const mine = await track(bob, job.id);
    const theirs = await track(alice, job.id);
    await updateApplication(bob, mine.id, { status: 'INTERVIEW', notes: 'round 2' });

    await deleteApplication(bob, mine.id);

    expect(await Application.findById(mine.id)).toBeNull();
    expect(await Application.findById(theirs.id)).not.toBeNull();
    expect((await getJob(bob, job.id)).application).toBeNull();
    expect(await Job.findById(job.id)).not.toBeNull();
  });

  it('answers 404 for someone else’s record and keeps it', async () => {
    const job = await seedJob(alice);
    const saved = await track(bob, job.id);

    await expectAppError(deleteApplication(alice, saved.id), 404, 'NOT_FOUND');

    expect(await Application.findById(saved.id)).not.toBeNull();
  });

  it('answers 404 when deleting twice', async () => {
    const job = await seedJob(alice);
    const saved = await track(bob, job.id);
    await deleteApplication(bob, saved.id);

    await expectAppError(deleteApplication(bob, saved.id), 404, 'NOT_FOUND');
  });

  it('can clear the card of a removed job', async () => {
    const job = await seedJob(alice);
    const saved = await track(bob, job.id);
    await deleteJob(alice, job.id);

    await deleteApplication(bob, saved.id);

    expect(await Application.countDocuments()).toBe(0);
  });

  it('does not bring back access to a PRIVATE job', async () => {
    const job = await seedJob(alice);
    const saved = await track(bob, job.id);
    await updateJob(alice, job.id, { visibility: 'PRIVATE' });

    await deleteApplication(bob, saved.id);

    await expectAppError(createApplication(bob, { jobId: job.id }), 404, 'NOT_FOUND');
  });
});

describe('what a tracker sees when the poster withdraws the job', () => {
  it('shows HIDDEN_BY_POSTER with no job content when the job is made PRIVATE, and recovers when public again', async () => {
    const job = await seedJob(alice, { title: 'Secret Title', description: 'Secret text' });
    const saved = await track(bob, job.id);
    await updateApplication(bob, saved.id, { status: 'INTERVIEW', notes: 'round 2' });

    await updateJob(alice, job.id, { visibility: 'PRIVATE' });
    const hidden = await getApplication(bob, saved.id);

    expect(hidden).toMatchObject({
      status: 'INTERVIEW',
      notes: 'round 2',
      availability: { state: 'HIDDEN_BY_POSTER', reason: null },
      job: null,
    });
    expect(JSON.stringify(hidden)).not.toContain('Secret');
    expect((await listApplications(bob, listQuery)).applications[0]?.job).toBeNull();
    await expectAppError(getJob(bob, job.id), 404, 'NOT_FOUND');

    await updateJob(alice, job.id, { visibility: 'PUBLIC' });
    const restored = await getApplication(bob, saved.id);

    expect(restored.availability.state).toBe('AVAILABLE');
    expect(restored.job?.title).toBe('Secret Title');
    expect(restored.status).toBe('INTERVIEW');
  });

  it('keeps the creator’s own application AVAILABLE when they make the job PRIVATE', async () => {
    const job = await seedJob(alice);
    const saved = await track(alice, job.id);

    await updateJob(alice, job.id, { visibility: 'PRIVATE' });

    const mine = await getApplication(alice, saved.id);
    expect(mine.availability.state).toBe('AVAILABLE');
    expect(mine.job?.id).toBe(job.id);
  });

  it.each([
    ['FAKE_OR_MISLEADING' as const, 'FAKE_OR_MISLEADING'],
    ['REMOVED_BY_CREATOR' as const, 'REMOVED_BY_CREATOR'],
    [undefined, 'REMOVED_BY_CREATOR'],
  ])('shows REMOVED with the stored reason when the job is deleted (%s)', async (given, stored) => {
    const job = await seedJob(alice, { title: 'Secret Title', description: 'Secret text' });
    const saved = await track(bob, job.id);
    await updateApplication(bob, saved.id, { status: 'APPLIED', notes: 'sent CV' });

    await deleteJob(alice, job.id, given);
    const removed = await getApplication(bob, saved.id);
    const listed = (await listApplications(bob, listQuery)).applications[0];

    expect(removed).toMatchObject({
      status: 'APPLIED',
      notes: 'sent CV',
      availability: { state: 'REMOVED', reason: stored },
      job: null,
    });
    expect(listed?.availability).toEqual({ state: 'REMOVED', reason: stored });
    expect(JSON.stringify([removed, listed])).not.toContain('Secret');
    await expectAppError(createApplication(bob, { jobId: job.id }), 404, 'NOT_FOUND');
  });

  it('keeps a deleted job unreachable even after it was first made PRIVATE and then deleted', async () => {
    const job = await seedJob(alice);
    const saved = await track(bob, job.id);

    await updateJob(alice, job.id, { visibility: 'PRIVATE' });
    await deleteJob(alice, job.id, 'FAKE_OR_MISLEADING');

    const found = await getApplication(bob, saved.id);
    expect(found.availability).toEqual({ state: 'REMOVED', reason: 'FAKE_OR_MISLEADING' });
    expect(found.job).toBeNull();
  });

  it('resolves several states in one list without mixing them up', async () => {
    const open = await seedJob(alice, { title: 'Open' });
    const hidden = await seedJob(alice, { title: 'Hidden' });
    const fake = await seedJob(alice, { title: 'Fake' });
    const gone = await seedJob(alice, { title: 'Gone' });
    for (const job of [open, hidden, fake, gone]) {
      await track(bob, job.id);
    }
    await updateJob(alice, hidden.id, { visibility: 'PRIVATE' });
    await deleteJob(alice, fake.id, 'FAKE_OR_MISLEADING');
    await deleteJob(alice, gone.id);

    const states = new Map(
      (await listApplications(bob, listQuery)).applications.map((application) => [
        application.jobId,
        application.availability,
      ]),
    );

    expect(states.get(open.id)).toEqual({ state: 'AVAILABLE', reason: null });
    expect(states.get(hidden.id)).toEqual({ state: 'HIDDEN_BY_POSTER', reason: null });
    expect(states.get(fake.id)).toEqual({ state: 'REMOVED', reason: 'FAKE_OR_MISLEADING' });
    expect(states.get(gone.id)).toEqual({ state: 'REMOVED', reason: 'REMOVED_BY_CREATOR' });
  });
});

describe('the application summary on job views', () => {
  it('shows the caller’s own record on job detail and in Explore, and null for everyone else', async () => {
    const job = await seedJob(alice);
    const saved = await track(bob, job.id);

    const mine = await getJob(bob, job.id);
    const theirs = await getJob(alice, job.id);
    const explore = await listExploreJobs(bob, exploreQuery);
    const exploreOther = await listExploreJobs(alice, exploreQuery);

    expect(mine.application).toEqual({ id: saved.id, status: 'SAVED' });
    expect(theirs.application).toBeNull();
    expect(explore.jobs[0]?.application).toEqual({ id: saved.id, status: 'SAVED' });
    expect(exploreOther.jobs[0]?.application).toBeNull();
  });

  it('follows status changes and disappears when the record is removed', async () => {
    const job = await seedJob(alice);
    const saved = await track(bob, job.id);

    await updateApplication(bob, saved.id, { status: 'OFFER' });
    expect((await getJob(bob, job.id)).application).toEqual({ id: saved.id, status: 'OFFER' });

    await deleteApplication(bob, saved.id);
    expect((await getJob(bob, job.id)).application).toBeNull();
  });
});
