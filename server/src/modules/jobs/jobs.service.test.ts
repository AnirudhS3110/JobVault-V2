import mongoose from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from '../../test/database.js';
import { AppError } from '../../utils/app-error.js';
import { User } from '../auth/user.model.js';
import { Job, type IJob } from './job.model.js';
import {
  createJob,
  deleteJob,
  getJob,
  hasOwnJobFrom,
  listExploreJobs,
  listMyJobs,
  updateJob,
} from './jobs.service.js';
import { createJobSchema, type ExploreJobsQuery } from './jobs.validation.js';

const query: ExploreJobsQuery = { q: undefined, page: 1, limit: 20, openOnly: false, sort: 'newest' };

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

function newJob(overrides: Record<string, unknown> = {}) {
  return createJobSchema.parse({
    title: 'Backend Engineer',
    company: 'Acme',
    sourceUrl: 'https://example.com/jobs/1',
    visibility: 'PUBLIC',
    ...overrides,
  });
}

/** Inserts a job directly so tests can control createdAt. */
async function seed(createdBy: string, overrides: Partial<IJob> = {}) {
  return Job.create({
    title: 'Backend Engineer',
    company: 'Acme',
    sourceUrl: 'https://example.com/jobs/1',
    visibility: 'PUBLIC',
    createdBy,
    ...overrides,
  });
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
  await Promise.all([User.init(), Job.init()]);
});
afterAll(stopTestDatabase);
beforeEach(async () => {
  await clearTestDatabase();
  alice = await makeUser('alice');
  bob = await makeUser('bob');
});

describe('hasOwnJobFrom', () => {
  it('is true only for the caller’s own non-deleted job with that exact address', async () => {
    const job = await seed(alice, { sourceUrl: 'https://example.com/jobs/42' });

    expect(await hasOwnJobFrom(alice, 'https://example.com/jobs/42')).toBe(true);
    expect(await hasOwnJobFrom(bob, 'https://example.com/jobs/42')).toBe(false);
    expect(await hasOwnJobFrom(alice, 'https://example.com/jobs/43')).toBe(false);

    await deleteJob(alice, job.id);
    expect(await hasOwnJobFrom(alice, 'https://example.com/jobs/42')).toBe(false);
  });
});

describe('createJob', () => {
  it('stores the job for the caller and defaults to PRIVATE', async () => {
    const view = await createJob(
      alice,
      createJobSchema.parse({ title: 'T', company: 'C', sourceUrl: 'https://example.com/x' }),
    );

    expect(view.visibility).toBe('PRIVATE');
    expect(view.isOwner).toBe(true);
    expect(view.createdBy).toEqual({ name: 'alice', profilePicture: 'https://example.com/alice.png' });

    const stored = await Job.findById(view.id);
    expect(stored?.createdBy.toString()).toBe(alice);
    expect(stored?.deletedAt).toBeNull();
  });

  it('returns only the public job shape', async () => {
    const view = await createJob(alice, newJob());

    expect(Object.keys(view)).not.toContain('deletedAt');
    expect(JSON.stringify(view)).not.toContain('alice@example.com');
    expect(JSON.stringify(view)).not.toContain('google-alice');
    expect(view).toHaveProperty('description');
    expect(view).not.toHaveProperty('facets');
    expect(view.department).toBeNull();
  });

  it('derives facets on create', async () => {
    const view = await createJob(
      alice,
      newJob({
        department: 'DATA_AI',
        location: 'Remote, Bengaluru',
        employmentType: 'Full-time',
        experience: '2 years',
        salary: '₹ 6 LPA',
        skills: ['React', 'Node.js'],
      }),
    );

    const stored = await Job.findById(view.id);
    expect(view.department).toBe('DATA_AI');
    expect(stored?.facets).toMatchObject({
      workModes: ['REMOTE'],
      cities: ['Bengaluru'],
      experienceMin: 2,
      experienceMax: null,
      jobTypes: ['FULL_TIME'],
      salaryMin: 600000,
      salaryMax: 600000,
      stipendMin: null,
      stipendMax: null,
      skillKeys: ['react', 'node.js'],
    });
  });
});

describe('listExploreJobs', () => {
  it('returns only PUBLIC, non-deleted jobs, including other users, never PRIVATE ones', async () => {
    await seed(alice, { title: 'public-alice' });
    await seed(bob, { title: 'public-bob' });
    await seed(alice, { title: 'private-alice', visibility: 'PRIVATE' });
    await seed(bob, { title: 'private-bob', visibility: 'PRIVATE' });
    await seed(bob, { title: 'deleted-bob', deletedAt: new Date() });

    const { jobs, pagination } = await listExploreJobs(alice, query);

    expect(jobs.map((job) => job.title).sort()).toEqual(['public-alice', 'public-bob']);
    expect(pagination.total).toBe(2);
  });

  it('orders newest first and uses _id as the tie-breaker', async () => {
    const same = new Date('2026-06-01T00:00:00Z');
    await seed(alice, { title: 'oldest', createdAt: new Date('2026-01-01T00:00:00Z') });
    const tieA = await seed(alice, { title: 'tie-a', createdAt: same });
    const tieB = await seed(alice, { title: 'tie-b', createdAt: same });
    await seed(alice, { title: 'newest', createdAt: new Date('2026-12-01T00:00:00Z') });

    const { jobs } = await listExploreJobs(alice, query);

    const newerTie = tieB.id > tieA.id ? 'tie-b' : 'tie-a';
    const olderTie = newerTie === 'tie-b' ? 'tie-a' : 'tie-b';
    expect(jobs.map((job) => job.title)).toEqual(['newest', newerTie, olderTie, 'oldest']);
  });

  it('paginates with totals and does not repeat or skip jobs', async () => {
    for (let i = 0; i < 5; i += 1) {
      await seed(alice, { title: `job-${i}`, createdAt: new Date(2026, 0, i + 1) });
    }

    const first = await listExploreJobs(alice, { ...query, page: 1, limit: 2 });
    const second = await listExploreJobs(alice, { ...query, page: 2, limit: 2 });
    const third = await listExploreJobs(alice, { ...query, page: 3, limit: 2 });
    const beyond = await listExploreJobs(alice, { ...query, page: 4, limit: 2 });

    expect(first.pagination).toEqual({ page: 1, limit: 2, total: 5, totalPages: 3 });
    expect([...first.jobs, ...second.jobs, ...third.jobs].map((job) => job.title)).toEqual([
      'job-4',
      'job-3',
      'job-2',
      'job-1',
      'job-0',
    ]);
    expect(beyond.jobs).toEqual([]);
  });

  it('omits the description from list items', async () => {
    await seed(alice, { description: 'long text' });

    const { jobs } = await listExploreJobs(alice, query);

    expect(jobs[0]).not.toHaveProperty('description');
  });

  it('reports the creator name and picture and isOwner per viewer', async () => {
    await seed(alice);

    const asAlice = (await listExploreJobs(alice, query)).jobs[0];
    const asBob = (await listExploreJobs(bob, query)).jobs[0];

    expect(asAlice?.isOwner).toBe(true);
    expect(asBob?.isOwner).toBe(false);
    expect(asBob?.createdBy).toEqual({ name: 'alice', profilePicture: 'https://example.com/alice.png' });
  });

  it('returns createdBy null when the creator no longer exists', async () => {
    await seed(new mongoose.Types.ObjectId().toString());

    const { jobs } = await listExploreJobs(alice, query);

    expect(jobs[0]?.createdBy).toBeNull();
  });

  it('sorts closing soonest, then no closing date, then closed jobs, ties newest first', async () => {
    const now = new Date('2026-12-22T12:00:00.000Z');
    const at = (offsetDays: number, hours = 0) =>
      new Date(now.getTime() + offsetDays * 24 * 3600_000 + hours * 3600_000);
    const sameClosing = at(5);
    const sameCreated = at(-10);
    const tieA = await seed(alice, {
      title: 'tie-a',
      closingDate: sameClosing,
      createdAt: sameCreated,
    });
    const tieB = await seed(alice, {
      title: 'tie-b',
      closingDate: sameClosing,
      createdAt: sameCreated,
    });
    await seed(alice, { title: 'near', closingDate: at(1), createdAt: at(-10) });
    await seed(alice, { title: 'far', closingDate: at(10), createdAt: at(-20) });
    await seed(alice, { title: 'nodate', closingDate: null, createdAt: at(-5) });
    await seed(alice, {
      title: 'closed-tie-new',
      closingDate: at(-2),
      createdAt: at(-1),
    });
    await seed(alice, {
      title: 'closed-older',
      closingDate: at(-2),
      createdAt: at(-30),
    });
    await seed(alice, {
      title: 'closed-oldest',
      closingDate: at(-5),
      createdAt: at(-1),
    });
    const [newerTie, olderTie] = tieB.id > tieA.id ? ['tie-b', 'tie-a'] : ['tie-a', 'tie-b'];

    const { jobs } = await listExploreJobs(alice, { ...query, sort: 'closing' }, { now });

    expect(jobs.map((job) => job.title)).toEqual([
      'near',
      newerTie,
      olderTie,
      'far',
      'nodate',
      'closed-tie-new',
      'closed-older',
      'closed-oldest',
    ]);
  });
});

describe('keyword search', () => {
  beforeEach(async () => {
    await seed(alice, { title: 'Frontend Developer', company: 'Globex', skills: ['React'] });
    await seed(alice, { title: 'Data Analyst', company: 'Initech', location: 'Berlin' });
    await seed(alice, {
      title: 'Platform Engineer',
      company: 'Acme',
      description: 'We use Kubernetes and C++ daily',
    });
    await seed(alice, { title: 'Hidden Role', company: 'Acme', visibility: 'PRIVATE' });
  });

  async function titles(q: string): Promise<string[]> {
    const { jobs } = await listExploreJobs(alice, { ...query, q });
    return jobs.map((job) => job.title).sort();
  }

  it('matches case-insensitively as a substring in the title', async () => {
    expect(await titles('FRONT')).toEqual(['Frontend Developer']);
  });

  it.each([
    ['company', 'initech', 'Data Analyst'],
    ['location', 'berlin', 'Data Analyst'],
    ['skills', 'react', 'Frontend Developer'],
    ['description', 'kubernetes', 'Platform Engineer'],
  ])('matches in the %s field', async (_field, q, expected) => {
    expect(await titles(q)).toEqual([expected]);
  });

  it('requires every term to match, across different fields', async () => {
    expect(await titles('acme engineer')).toEqual(['Platform Engineer']);
    expect(await titles('acme analyst')).toEqual([]);
  });

  it('treats regular-expression characters literally', async () => {
    expect(await titles('c++')).toEqual(['Platform Engineer']);
    expect(await titles('(')).toEqual([]);
    expect(await titles('.*')).toEqual([]);
    expect(await titles('[a-z]')).toEqual([]);
  });

  it('never returns PRIVATE jobs even when they match', async () => {
    expect(await titles('hidden')).toEqual([]);
  });

  it('counts only matches in the pagination total', async () => {
    const { pagination } = await listExploreJobs(alice, { ...query, q: 'acme' });

    expect(pagination.total).toBe(1);
  });
});

describe('listMyJobs', () => {
  it('returns only the caller’s non-deleted jobs of both visibilities', async () => {
    await seed(alice, { title: 'mine-public' });
    await seed(alice, { title: 'mine-private', visibility: 'PRIVATE' });
    await seed(alice, { title: 'mine-deleted', deletedAt: new Date() });
    await seed(bob, { title: 'theirs-public' });
    await seed(bob, { title: 'theirs-private', visibility: 'PRIVATE' });

    const { jobs, pagination } = await listMyJobs(alice, query);

    expect(jobs.map((job) => job.title).sort()).toEqual(['mine-private', 'mine-public']);
    expect(jobs.every((job) => job.isOwner)).toBe(true);
    expect(pagination.total).toBe(2);
  });

  it('filters by visibility and by search term', async () => {
    await seed(alice, { title: 'Alpha', visibility: 'PUBLIC' });
    await seed(alice, { title: 'Alpha Private', visibility: 'PRIVATE' });
    await seed(alice, { title: 'Beta', visibility: 'PRIVATE' });

    const privateOnly = await listMyJobs(alice, { ...query, visibility: 'PRIVATE' });
    const searched = await listMyJobs(alice, { ...query, q: 'alpha' });

    expect(privateOnly.jobs.map((job) => job.title).sort()).toEqual(['Alpha Private', 'Beta']);
    expect(searched.jobs.map((job) => job.title).sort()).toEqual(['Alpha', 'Alpha Private']);
  });

  it('orders newest first', async () => {
    await seed(alice, { title: 'old', createdAt: new Date('2026-01-01T00:00:00Z') });
    await seed(alice, { title: 'new', createdAt: new Date('2026-06-01T00:00:00Z') });

    const { jobs } = await listMyJobs(alice, query);

    expect(jobs.map((job) => job.title)).toEqual(['new', 'old']);
  });
});

describe('getJob', () => {
  it('returns the full job including description to its creator, even when private', async () => {
    const job = await seed(alice, { visibility: 'PRIVATE', description: 'secret details' });

    const view = await getJob(alice, job.id);

    expect(view.description).toBe('secret details');
    expect(view.isOwner).toBe(true);
  });

  it('returns another user’s PUBLIC job', async () => {
    const job = await seed(alice);

    const view = await getJob(bob, job.id);

    expect(view.isOwner).toBe(false);
  });

  it('hides another user’s PRIVATE job as not found', async () => {
    const job = await seed(alice, { visibility: 'PRIVATE' });

    await expectAppError(getJob(bob, job.id), 404, 'NOT_FOUND');
  });

  it('treats a missing job as not found', async () => {
    await expectAppError(getJob(alice, new mongoose.Types.ObjectId().toString()), 404, 'NOT_FOUND');
  });

  it('treats a soft-deleted job as not found, even for its creator', async () => {
    const job = await seed(alice, { deletedAt: new Date() });

    await expectAppError(getJob(alice, job.id), 404, 'NOT_FOUND');
  });
});

describe('updateJob', () => {
  it('updates only the supplied fields', async () => {
    const job = await seed(alice, { title: 'Old', company: 'Acme', location: 'Paris' });

    const view = await updateJob(alice, job.id, { title: 'New', skills: ['Go'] });

    expect(view).toMatchObject({ title: 'New', company: 'Acme', location: 'Paris', skills: ['Go'] });
    const stored = await Job.findById(job.id);
    expect(stored?.title).toBe('New');
    expect(stored?.updatedAt.getTime()).toBeGreaterThanOrEqual(job.updatedAt.getTime());
  });

  it('can clear optional fields', async () => {
    const job = await seed(alice, { location: 'Paris', salary: '$1' });

    const view = await updateJob(alice, job.id, { location: null });

    expect(view.location).toBeNull();
    expect(view.salary).toBe('$1');
  });

  it('lets the creator change visibility and removes a job from Explore when made PRIVATE', async () => {
    const job = await seed(alice);
    expect((await listExploreJobs(bob, query)).jobs).toHaveLength(1);

    const view = await updateJob(alice, job.id, { visibility: 'PRIVATE' });

    expect(view.visibility).toBe('PRIVATE');
    expect((await listExploreJobs(bob, query)).jobs).toHaveLength(0);
    await expectAppError(getJob(bob, job.id), 404, 'NOT_FOUND');
  });

  it('re-derives facets when a source field changes and clears them when facts are cleared', async () => {
    const job = await seed(alice, {
      title: 'Backend Engineer',
      location: 'Remote, Bengaluru',
      employmentType: 'Full-time',
      experience: '2 years',
      salary: '₹ 6 LPA',
      skills: ['React'],
    });

    await updateJob(alice, job.id, { location: 'Pune', skills: [] });
    let stored = await Job.findById(job.id);
    expect(stored?.facets).toMatchObject({
      workModes: [],
      cities: ['Pune'],
      skillKeys: [],
      experienceMin: 2,
      salaryMin: 600000,
    });

    await updateJob(alice, job.id, {
      experience: null,
      salary: null,
      employmentType: null,
      internshipDuration: null,
    });
    stored = await Job.findById(job.id);
    expect(stored?.facets).toMatchObject({
      experienceMin: null,
      experienceMax: null,
      salaryMin: null,
      salaryMax: null,
      jobTypes: [],
      durationMin: null,
      durationMax: null,
    });

    await updateJob(alice, job.id, { location: null });
    stored = await Job.findById(job.id);
    expect(stored?.facets).toMatchObject({ cities: [], workModes: [] });
  });

  it('never changes the creator or deletion state', async () => {
    const job = await seed(alice);

    await updateJob(alice, job.id, { title: 'Changed' });

    const stored = await Job.findById(job.id);
    expect(stored?.createdBy.toString()).toBe(alice);
    expect(stored?.deletedAt).toBeNull();
  });

  it('forbids a non-creator from editing a PUBLIC job and leaves it unchanged', async () => {
    const job = await seed(alice, { title: 'Original' });

    await expectAppError(updateJob(bob, job.id, { title: 'Hacked' }), 403, 'FORBIDDEN');

    expect((await Job.findById(job.id))?.title).toBe('Original');
  });

  it('reports another user’s PRIVATE job as not found', async () => {
    const job = await seed(alice, { visibility: 'PRIVATE' });

    await expectAppError(updateJob(bob, job.id, { title: 'x' }), 404, 'NOT_FOUND');
  });

  it('cannot update a deleted or missing job', async () => {
    const deleted = await seed(alice, { deletedAt: new Date() });

    await expectAppError(updateJob(alice, deleted.id, { title: 'x' }), 404, 'NOT_FOUND');
    await expectAppError(
      updateJob(alice, new mongoose.Types.ObjectId().toString(), { title: 'x' }),
      404,
      'NOT_FOUND',
    );
  });
});

describe('deleteJob', () => {
  it('soft-deletes: the document stays but disappears from every query', async () => {
    const job = await seed(alice);

    await deleteJob(alice, job.id);

    const stored = await Job.findById(job.id);
    expect(stored?.deletedAt).toBeInstanceOf(Date);
    expect((await listExploreJobs(bob, query)).jobs).toHaveLength(0);
    expect((await listMyJobs(alice, query)).jobs).toHaveLength(0);
    await expectAppError(getJob(alice, job.id), 404, 'NOT_FOUND');
    await expectAppError(updateJob(alice, job.id, { title: 'x' }), 404, 'NOT_FOUND');
  });

  it('stores REMOVED_BY_CREATOR when no reason is given', async () => {
    const job = await seed(alice);

    await deleteJob(alice, job.id);

    expect((await Job.findById(job.id))?.deletionReason).toBe('REMOVED_BY_CREATOR');
  });

  it('stores the reason the creator gives', async () => {
    const job = await seed(alice);

    await deleteJob(alice, job.id, 'FAKE_OR_MISLEADING');

    expect((await Job.findById(job.id))?.deletionReason).toBe('FAKE_OR_MISLEADING');
  });

  it('keeps the first reason when deleting twice', async () => {
    const job = await seed(alice);
    await deleteJob(alice, job.id, 'FAKE_OR_MISLEADING');

    await expectAppError(deleteJob(alice, job.id, 'REMOVED_BY_CREATOR'), 404, 'NOT_FOUND');

    expect((await Job.findById(job.id))?.deletionReason).toBe('FAKE_OR_MISLEADING');
  });

  it('records no reason for a job that is merely made private', async () => {
    const job = await seed(alice);

    await updateJob(alice, job.id, { visibility: 'PRIVATE' });

    const stored = await Job.findById(job.id);
    expect(stored?.deletedAt).toBeNull();
    expect(stored?.deletionReason).toBeNull();
  });

  it('returns not found when deleting twice', async () => {
    const job = await seed(alice);
    await deleteJob(alice, job.id);

    await expectAppError(deleteJob(alice, job.id), 404, 'NOT_FOUND');
  });

  it('forbids a non-creator from deleting a PUBLIC job', async () => {
    const job = await seed(alice);

    await expectAppError(deleteJob(bob, job.id), 403, 'FORBIDDEN');

    expect((await Job.findById(job.id))?.deletedAt).toBeNull();
  });

  it('lets a non-creator neither delete nor mark a PUBLIC job as fake', async () => {
    const job = await seed(alice);

    await expectAppError(deleteJob(bob, job.id, 'FAKE_OR_MISLEADING'), 403, 'FORBIDDEN');

    const stored = await Job.findById(job.id);
    expect(stored?.deletedAt).toBeNull();
    expect(stored?.deletionReason).toBeNull();
  });

  it('reports another user’s PRIVATE job as not found and leaves it intact', async () => {
    const job = await seed(alice, { visibility: 'PRIVATE' });

    await expectAppError(deleteJob(bob, job.id), 404, 'NOT_FOUND');

    expect((await Job.findById(job.id))?.deletedAt).toBeNull();
  });
});
