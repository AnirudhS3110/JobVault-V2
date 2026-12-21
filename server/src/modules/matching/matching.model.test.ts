import mongoose from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from '../../test/database.js';
import { JobMatch, JOB_MATCH_TTL_SECONDS } from './job-match.model.js';
import { MatchRun, MATCH_RUN_TTL_SECONDS } from './match-run.model.js';

function runDoc(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    userId: new mongoose.Types.ObjectId(),
    status: 'QUEUED',
    active: true,
    preferencesHash: 'a'.repeat(64),
    preferences: {
      roles: ['Backend developer'],
      skills: ['Node.js'],
      experienceYears: 1,
      summary: null,
      locations: [],
      jobTypes: [],
    },
    jobs: [
      {
        jobId: new mongoose.Types.ObjectId(),
        contentHash: 'b'.repeat(64),
        title: 'Backend Engineer',
        company: 'Acme',
        description: 'Build APIs',
        location: null,
        employmentType: null,
        experience: null,
        salary: null,
        internshipDuration: null,
        skills: ['Node.js'],
      },
    ],
    totalJobs: 1,
    scoredJobs: 0,
    errorCode: null,
    ...overrides,
  };
}

beforeAll(async () => {
  await startTestDatabase();
  await Promise.all([MatchRun.init(), JobMatch.init()]);
});
afterAll(stopTestDatabase);
beforeEach(clearTestDatabase);

describe('MatchRun model', () => {
  it('starts QUEUED with no error and keeps copies out of ordinary queries', async () => {
    const created = await MatchRun.create(runDoc());
    expect(created.status).toBe('QUEUED');
    expect(created.active).toBe(true);
    expect(created.errorCode).toBeNull();
    expect(created.consideredJobs).toBe(0);
    expect(created.quickReadDone).toBe(false);
    expect(created.totalJobs).toBe(1);
    expect(created.scoredJobs).toBe(0);
    expect(created.createdAt).toBeInstanceOf(Date);

    const ordinary = await MatchRun.findById(created._id).lean();
    if (!ordinary) {
      throw new Error('run missing');
    }
    expect('preferences' in ordinary).toBe(false);
    expect('jobs' in ordinary).toBe(false);
    expect(JSON.stringify(ordinary)).not.toContain('Node.js');

    const withCopies = await MatchRun.findById(created._id).select('+preferences +jobs').lean();
    expect(withCopies?.preferences).toMatchObject({ roles: ['Backend developer'] });
    expect(withCopies?.jobs).toHaveLength(1);
    expect(withCopies?.jobs[0]).toMatchObject({ title: 'Backend Engineer' });
  });

  it('allows at most one active run per user with a partial unique index', async () => {
    const userId = new mongoose.Types.ObjectId();
    const first = await MatchRun.create(runDoc({ userId }));

    await expect(MatchRun.create(runDoc({ userId }))).rejects.toThrow(/duplicate key/i);

    // Another user can have an active run.
    await expect(MatchRun.create(runDoc())).resolves.toBeDefined();

    // Once the first run is no longer active, a new active run is allowed.
    await MatchRun.updateOne({ _id: first._id }, { $unset: { active: 1 }, $set: { status: 'COMPLETED' } });
    await expect(MatchRun.create(runDoc({ userId }))).resolves.toBeDefined();

    // Inactive historical runs do not collide.
    await expect(
      MatchRun.create(runDoc({ userId, active: undefined, status: 'FAILED', errorCode: 'TIMEOUT' })),
    ).resolves.toBeDefined();

    const indexes = await MatchRun.collection.indexes();
    const activeIndex = indexes.find(
      (index) => JSON.stringify(index.key) === '{"userId":1}' && index.unique === true,
    );
    expect(activeIndex).toBeDefined();
    expect(activeIndex?.partialFilterExpression).toEqual({ active: true });
  });

  it('stores consideredJobs and the quick-read marker', async () => {
    const created = await MatchRun.create(
      runDoc({ consideredJobs: 100, quickReadDone: true, totalJobs: 20 }),
    );
    expect(created).toMatchObject({ consideredJobs: 100, quickReadDone: true, totalJobs: 20 });
  });

  it('builds the 24-hour TTL index and the per-user time index', async () => {
    const indexes = await MatchRun.collection.indexes();
    const ttl = indexes.find((index) => JSON.stringify(index.key) === '{"createdAt":1}');
    const perUser = indexes.find((index) => JSON.stringify(index.key) === '{"userId":1,"createdAt":1}');
    expect(ttl?.expireAfterSeconds).toBe(MATCH_RUN_TTL_SECONDS);
    expect(ttl?.expireAfterSeconds).toBe(24 * 60 * 60);
    expect(perUser).toBeDefined();
  });

  it('rejects unknown statuses and error codes', async () => {
    await expect(MatchRun.create(runDoc({ status: 'SOMETHING' }))).rejects.toThrow(/validation failed/i);
    await expect(MatchRun.create(runDoc({ errorCode: 'SOMETHING' }))).rejects.toThrow(/validation failed/i);
  });
});

describe('JobMatch model', () => {
  function matchDoc(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
      userId: new mongoose.Types.ObjectId(),
      jobId: new mongoose.Types.ObjectId(),
      preferencesHash: 'a'.repeat(64),
      contentHash: 'b'.repeat(64),
      score: 80,
      requirements: [{ text: 'Node.js', importance: 'MUST', result: 'MET' }],
      scoredAt: new Date(),
      ...overrides,
    };
  }

  it('defaults score to null, limitedByExperience to false and notSuitable to false, stores requirements, and allows one match per user and job', async () => {
    const base = matchDoc({ score: undefined, requirements: undefined });
    const created = await JobMatch.create(base);
    expect(created.score).toBeNull();
    expect(created.requirements).toEqual([]);
    expect(created.limitedByExperience).toBe(false);
    expect(created.notSuitable).toBe(false);

    const rejection = await JobMatch.create(
      matchDoc({ score: null, notSuitable: true, requirements: [] }),
    );
    expect(rejection.notSuitable).toBe(true);

    await expect(JobMatch.create(matchDoc({ userId: base.userId, jobId: base.jobId }))).rejects.toThrow(
      /duplicate key/i,
    );
    // Another user may have their own match for the same job.
    await expect(JobMatch.create(matchDoc({ jobId: base.jobId }))).resolves.toBeDefined();

    const indexes = await JobMatch.collection.indexes();
    const unique = indexes.find(
      (index) => JSON.stringify(index.key) === '{"userId":1,"jobId":1}' && index.unique === true,
    );
    expect(unique).toBeDefined();

    const ttl = indexes.find((index) => JSON.stringify(index.key) === '{"scoredAt":1}');
    expect(ttl?.expireAfterSeconds).toBe(JOB_MATCH_TTL_SECONDS);
    expect(ttl?.expireAfterSeconds).toBe(90 * 24 * 60 * 60);
  });

  it('rejects unknown requirement importance or result', async () => {
    await expect(
      JobMatch.create(
        matchDoc({
          requirements: [{ text: 'Node.js', importance: 'MAYBE', result: 'MET' }],
        }),
      ),
    ).rejects.toThrow(/validation failed/i);
    await expect(
      JobMatch.create(
        matchDoc({
          requirements: [{ text: 'Node.js', importance: 'MUST', result: 'NO' }],
        }),
      ),
    ).rejects.toThrow(/validation failed/i);
  });
});
