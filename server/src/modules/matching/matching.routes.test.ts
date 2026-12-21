import { randomUUID } from 'node:crypto';
import { Types } from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../app.js';
import { DEFAULT_RATE_LIMITS } from '../../middlewares/rate-limit.middleware.js';
import { loginAgent, registerFakeGoogleStrategy, type TestGoogleClaims } from '../../test/auth.js';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from '../../test/database.js';
import { createSecretBox } from '../../utils/secret-box.js';
import { AiKey } from '../ai-keys/ai-key.model.js';
import { Application } from '../applications/application.model.js';
import { User } from '../auth/user.model.js';
import { Community } from '../communities/community.model.js';
import { CommunityMembership } from '../communities/community-membership.model.js';
import { createEmbeddingsService } from '../embeddings/embeddings.service.js';
import { encodeVector, SearchVector } from '../embeddings/search-vector.model.js';
import {
  buildJobSearchText,
  buildPreferencesSearchText,
  configureSearchIndex,
} from '../embeddings/search-index.js';
import { JobPreferences } from '../job-preferences/job-preferences.model.js';
import { Job, type JobDocument } from '../jobs/job.model.js';
import { JobMatch, type JobRequirement } from './job-match.model.js';
import {
  MatchRun,
  type MatchErrorCode,
  type MatchRunDocument,
  type MatchRunStatus,
} from './match-run.model.js';
import {
  jobContentHash,
  preferencesContentHash,
  toJobContent,
  toPreferencesContent,
  type PreferencesContent,
} from './matching.content.js';
import type { MatchingRouterOptions } from './matching.routes.js';
import type { MatchingQueue } from './matching.service.js';

type Agent = ReturnType<typeof request.agent>;

interface ErrorBody {
  success: false;
  error: { code: string; message: string; details?: unknown };
}

interface RunBody {
  id: string;
  status: MatchRunStatus;
  consideredJobs: number;
  totalJobs: number;
  scoredJobs: number;
  incomplete: boolean;
  error: { code: MatchErrorCode; message: string } | null;
  createdAt: string;
}

interface MatchBody {
  job: Record<string, unknown>;
  score: number | null;
  requirements: JobRequirement[];
  limitedByExperience: boolean;
  outdated: boolean;
  scoredAt: string;
}

interface MatchesBody {
  success: true;
  data: {
    available: boolean;
    matches: MatchBody[];
    run: RunBody | null;
    nothingNew?: true;
  };
}

const SECRET = 'a1'.repeat(32);
const KEY = 'fake-gemini-key-000000001a2b';
const ALICE: TestGoogleClaims = {
  sub: 'google-alice',
  email: 'alice@example.com',
  email_verified: true,
  name: 'Alice',
};
const BOB: TestGoogleClaims = {
  sub: 'google-bob',
  email: 'bob@example.com',
  email_verified: true,
  name: 'Bob',
};
const CAROL: TestGoogleClaims = {
  sub: 'google-carol',
  email: 'carol@example.com',
  email_verified: true,
  name: 'Carol',
};

const PREFERENCES: PreferencesContent = {
  roles: ['Backend developer'],
  skills: ['Node.js'],
  experienceYears: 1,
  summary: 'Built a job tracker.',
  locations: ['Remote'],
  jobTypes: ['FULL_TIME'],
};

const THREE_REQUIREMENTS: JobRequirement[] = [
  { text: 'Node.js', importance: 'MUST', result: 'MET' },
  { text: 'MongoDB', importance: 'MUST', result: 'MET' },
  { text: 'Docker', importance: 'NICE', result: 'MISSING' },
];

let enqueued: string[];
let enqueueFailure: Error | null;
let queue: MatchingQueue;
let app: ReturnType<typeof createApp>;
let alice: Agent;
let bob: Agent;
let carol: Agent;

function fakeQueue(): MatchingQueue {
  return {
    enqueue: vi.fn((runId: string) => {
      if (enqueueFailure) {
        return Promise.reject(enqueueFailure);
      }
      enqueued.push(runId);
      return Promise.resolve();
    }),
  };
}

interface Harness {
  app: ReturnType<typeof createApp>;
  alice: Agent;
  bob: Agent;
  carol: Agent;
}

async function harness(options: MatchingRouterOptions = {}): Promise<Harness> {
  const testApp = createApp({
    matching: {
      encryptionSecret:
        'encryptionSecret' in options ? options.encryptionSecret : SECRET,
      queue: 'queue' in options ? options.queue : queue,
      now: options.now,
    },
  });
  // createApp() installs the real Google strategy; swap the fake back in before signing in.
  registerFakeGoogleStrategy();
  return {
    app: testApp,
    alice: await loginAgent(testApp, ALICE),
    bob: await loginAgent(testApp, BOB),
    carol: await loginAgent(testApp, CAROL),
  };
}

async function userIdOf(email: string): Promise<string> {
  const user = await User.findOne({ email }).lean();
  if (!user) {
    throw new Error('Test user is missing');
  }
  return user._id.toString();
}

async function seedKey(email: string, status: 'ACTIVE' | 'REJECTED' = 'ACTIVE'): Promise<string> {
  const userId = await userIdOf(email);
  const box = createSecretBox(SECRET);
  await AiKey.updateOne(
    { userId },
    {
      $set: {
        ...box.seal(KEY, userId),
        lastFour: KEY.slice(-4),
        status,
        savedAt: new Date(),
      },
    },
    { upsert: true },
  );
  return userId;
}

async function seedPreferences(
  email: string,
  overrides: Partial<PreferencesContent> = {},
): Promise<{ userId: string; preferences: PreferencesContent }> {
  const userId = await userIdOf(email);
  const preferences = toPreferencesContent({ ...PREFERENCES, ...overrides });
  await JobPreferences.updateOne(
    { userId },
    { $set: preferences },
    { upsert: true, runValidators: true },
  );
  return { userId, preferences };
}

interface JobSeed {
  title?: string;
  company?: string;
  description?: string | null;
  location?: string | null;
  employmentType?: string | null;
  skills?: string[];
  visibility?: 'PUBLIC' | 'PRIVATE' | 'COMMUNITY';
  communityIds?: Types.ObjectId[];
  closingDate?: Date | null;
  createdAt?: Date;
  deletedAt?: Date | null;
}

async function createJob(ownerId: string, overrides: JobSeed = {}): Promise<JobDocument> {
  return Job.create({
    title: 'Backend Engineer',
    company: 'Acme',
    description: 'Build APIs with Node.js',
    sourceUrl: 'https://example.com/job',
    location: 'Remote',
    employmentType: 'Full-time',
    skills: ['Node.js'],
    visibility: 'PUBLIC',
    createdBy: ownerId,
    ...overrides,
  });
}

async function seedMatch(
  userId: string,
  job: JobDocument,
  options: {
    score?: number | null;
    requirements?: JobRequirement[];
    limitedByExperience?: boolean;
    preferencesHash?: string;
    contentHash?: string;
    scoredAt?: Date;
    notSuitable?: boolean;
  } = {},
) {
  const preferences = await JobPreferences.findOne({ userId }).lean();
  const preferencesHash =
    options.preferencesHash ??
    preferencesContentHash(
      preferences ? toPreferencesContent(preferences) : PREFERENCES,
    );
  const content = toJobContent(job);
  return JobMatch.create({
    userId,
    jobId: job._id,
    preferencesHash,
    contentHash: options.contentHash ?? jobContentHash(content),
    score: options.score === undefined ? 80 : options.score,
    requirements: options.requirements ?? THREE_REQUIREMENTS,
    limitedByExperience: options.limitedByExperience ?? false,
    notSuitable: options.notSuitable ?? false,
    scoredAt: options.scoredAt ?? new Date(),
  });
}

function unitVector(axis: number): Float32Array {
  const vector = new Float32Array(384);
  vector[axis] = 1;
  return vector;
}

const embeddingService = createEmbeddingsService({ queue: null });

async function seedVector(
  kind: 'JOB' | 'PREFERENCES',
  ownerId: string,
  text: string,
  vector: Float32Array,
): Promise<void> {
  await SearchVector.create({
    kind,
    ownerId,
    contentHash: embeddingService.hashText(text),
    text: null,
    vector: encodeVector(vector),
  });
}

async function seedJobVector(job: JobDocument, vector: Float32Array): Promise<void> {
  await seedVector(
    'JOB',
    job._id.toString(),
    buildJobSearchText({
      _id: job._id,
      title: job.title,
      skills: job.skills,
      employmentType: job.employmentType,
      location: job.location,
      description: job.description,
      visibility: job.visibility,
    }),
    vector,
  );
}

async function seedPreferencesVector(
  userId: string,
  preferences: PreferencesContent,
  vector: Float32Array,
): Promise<void> {
  await seedVector('PREFERENCES', userId, buildPreferencesSearchText(preferences), vector);
}

function copyOfJob(job: JobDocument) {
  const content = toJobContent(job);
  return {
    jobId: job._id,
    contentHash: jobContentHash(content),
    ...content,
  };
}

interface RunSeed {
  status?: MatchRunStatus;
  active?: boolean;
  createdAt?: Date;
  errorCode?: MatchErrorCode | null;
  preferences?: PreferencesContent;
  jobs?: ReturnType<typeof copyOfJob>[];
  consideredJobs?: number;
  quickReadDone?: boolean;
  totalJobs?: number;
  scoredJobs?: number;
}

async function seedRun(userId: string, options: RunSeed = {}) {
  const status = options.status ?? 'COMPLETED';
  const active =
    options.active ?? (status === 'QUEUED' || status === 'PROCESSING');
  const preferences = options.preferences ?? PREFERENCES;
  const jobs = options.jobs ?? [];
  const at = options.createdAt ?? new Date();
  return MatchRun.create({
    userId,
    status,
    ...(active && { active: true }),
    preferencesHash: preferencesContentHash(preferences),
    preferences,
    jobs,
    consideredJobs: options.consideredJobs ?? jobs.length,
    quickReadDone: options.quickReadDone ?? false,
    totalJobs: options.totalJobs ?? jobs.length,
    scoredJobs: options.scoredJobs ?? 0,
    errorCode: options.errorCode ?? null,
    createdAt: at,
    updatedAt: at,
  });
}

async function storedRun(runId: string): Promise<MatchRunDocument> {
  const run = await MatchRun.findById(runId).select('+preferences +jobs').lean<MatchRunDocument>();
  if (!run) {
    throw new Error('run missing');
  }
  return run;
}

async function createCommunity(adminId: string, name = 'Placement Batch 2027') {
  return Community.create({
    name,
    description: null,
    adminId,
    sharingPolicy: 'EVERYONE',
    inviteCode: randomUUID(),
  });
}

async function addMembership(
  communityId: Types.ObjectId,
  userId: string,
  status: 'ACTIVE' | 'PENDING',
  role: 'MEMBER' | 'MODERATOR' = 'MEMBER',
) {
  return CommunityMembership.create({
    communityId,
    userId,
    role,
    status,
    joinedAt: status === 'ACTIVE' ? new Date() : null,
  });
}

function expectNoJobLeak(body: unknown, job: JobDocument, extra: string[] = []): void {
  const text = JSON.stringify(body);
  expect(text).not.toContain(job._id.toString());
  expect(text).not.toContain(job.title);
  expect(text).not.toContain(job.company);
  expect(text).not.toContain(job.description ?? 'description-that-does-not-exist');
  for (const value of extra) {
    expect(text).not.toContain(value);
  }
}

beforeAll(async () => {
  await startTestDatabase();
  await Promise.all([
    User.init(),
    AiKey.init(),
    Application.init(),
    JobPreferences.init(),
    Job.init(),
    MatchRun.init(),
    JobMatch.init(),
    Community.init(),
    CommunityMembership.init(),
  ]);
});
afterAll(stopTestDatabase);
beforeEach(async () => {
  await clearTestDatabase();
  configureSearchIndex(null);
  enqueued = [];
  enqueueFailure = null;
  queue = fakeQueue();
  const ctx = await harness();
  app = ctx.app;
  alice = ctx.alice;
  bob = ctx.bob;
  carol = ctx.carol;
});

describe('authentication', () => {
  it.each([
    ['get', '/api/matches'],
    ['post', '/api/matches/runs'],
  ] as const)('requires a session for %s %s', async (method, path) => {
    const res = await request(app)[method](path);

    expect(res.status).toBe(401);
    expect((res.body as ErrorBody).error.code).toBe('UNAUTHORIZED');
  });

  it('checks the session before availability', async () => {
    const off = await harness({ encryptionSecret: null, queue: null });
    const getRes = await request(off.app).get('/api/matches');
    const postRes = await request(off.app).post('/api/matches/runs');

    expect(getRes.status).toBe(401);
    expect(postRes.status).toBe(401);
  });
});

describe('GET /api/matches', () => {
  it('returns available true with no matches and no run initially', async () => {
    const res = await alice.get('/api/matches');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      success: true,
      data: { available: true, matches: [], run: null },
    });
  });

  it.each([
    ['no secret', { encryptionSecret: null }],
    ['no queue', { queue: null }],
  ] as const)('reports available false when a required setting is missing (%s)', async (_label, options) => {
    const off = await harness(options);
    const userId = await userIdOf(ALICE.email);
    const job = await createJob(userId);
    await seedMatch(userId, job, { preferencesHash: 'x', contentHash: 'y' });

    const res = await off.alice.get('/api/matches');

    expect(res.status).toBe(200);
    const body = res.body as MatchesBody;
    expect(body.data.available).toBe(false);
    expect(body.data.matches).toHaveLength(1);
  });

  it('returns matches ordered by score then newest job, null scores last, with exact keys', async () => {
    const { userId } = await seedPreferences(ALICE.email);
    const older = await createJob(userId, {
      title: 'Backend Engineer A',
      createdAt: new Date('2026-12-20T10:00:00Z'),
    });
    const newer = await createJob(userId, {
      title: 'Backend Engineer B',
      createdAt: new Date('2026-12-21T10:00:00Z'),
    });
    const low = await createJob(userId, { title: 'Backend Engineer C' });
    const noScore = await createJob(userId, { title: 'Backend Engineer D' });
    await seedMatch(userId, older, { score: 80 });
    await seedMatch(userId, newer, { score: 80 });
    await seedMatch(userId, low, { score: 50 });
    await seedMatch(userId, noScore, { score: null });

    const res = await alice.get('/api/matches');

    expect(res.status).toBe(200);
    const body = res.body as MatchesBody;
    expect(Object.keys(body.data).sort()).toEqual(['available', 'matches', 'run']);
    expect(body.data.matches.map((match) => match.score)).toEqual([80, 80, 50, null]);
    expect(body.data.matches[0]?.job.id).toBe(newer._id.toString());
    expect(body.data.matches[1]?.job.id).toBe(older._id.toString());
    for (const match of body.data.matches) {
      expect(Object.keys(match).sort()).toEqual([
        'job',
        'limitedByExperience',
        'outdated',
        'requirements',
        'score',
        'scoredAt',
      ]);
      expect(match.limitedByExperience).toBe(false);
      expect(Object.keys(match.job)).not.toContain('description');
      expect(Object.keys(match.job)).toEqual(expect.arrayContaining(['id', 'application', 'communities']));
      for (const requirement of match.requirements) {
        expect(Object.keys(requirement).sort()).toEqual(['importance', 'result', 'text']);
      }
    }
    const text = JSON.stringify(res.body);
    expect(text).not.toContain(userId);
    expect(text).not.toContain('preferencesHash');
    expect(text).not.toContain('contentHash');
    expect(text).not.toContain('userId');
  });

  it('returns at most 200 matches', async () => {
    const { userId } = await seedPreferences(ALICE.email);
    const created = new Date(Date.UTC(2026, 0, 1, 0, 0, 0));
    const jobs = await Job.insertMany(
      Array.from({ length: 205 }, (_value, index) => ({
        title: `Backend Developer ${index}`,
        company: 'Acme',
        description: 'Build APIs with Node.js',
        sourceUrl: `https://example.com/job-${index}`,
        location: 'Remote',
        employmentType: 'Full-time',
        skills: ['Node.js'],
        visibility: 'PUBLIC',
        createdBy: userId,
        createdAt: new Date(created.getTime() + index * 1000),
        updatedAt: new Date(created.getTime() + index * 1000),
      })),
    );
    await JobMatch.insertMany(
      jobs.map((job, index) => ({
        userId,
        jobId: job._id,
        preferencesHash: preferencesContentHash(PREFERENCES),
        contentHash: jobContentHash(toJobContent(job)),
        score: index < 199 ? 80 : null,
        requirements: THREE_REQUIREMENTS,
        limitedByExperience: false,
        notSuitable: false,
        scoredAt: new Date(),
      })),
    );

    const res = await alice.get('/api/matches');

    expect(res.status).toBe(200);
    const matches = (res.body as MatchesBody).data.matches;
    expect(matches).toHaveLength(200);
    expect(matches.slice(0, 199).every((match) => match.score === 80)).toBe(true);
    expect(matches[199]?.score).toBeNull();
  });

  it('never returns jobs remembered as not suitable and does not count them towards the 200 limit', async () => {
    const { userId } = await seedPreferences(ALICE.email);
    const goodJobs = await Job.insertMany(
      Array.from({ length: 199 }, (_value, index) => ({
        title: `Good Backend Role ${index}`,
        company: 'Acme',
        description: 'Build APIs with Node.js',
        sourceUrl: `https://example.com/good-${index}`,
        visibility: 'PUBLIC',
        createdBy: userId,
      })),
    );
    await JobMatch.insertMany(
      goodJobs.map((job) => ({
        userId,
        jobId: job._id,
        preferencesHash: preferencesContentHash(PREFERENCES),
        contentHash: jobContentHash(toJobContent(job)),
        score: 80,
        requirements: THREE_REQUIREMENTS,
        limitedByExperience: false,
        notSuitable: false,
        scoredAt: new Date(),
      })),
    );
    const rejectedJobs = await Promise.all(
      Array.from({ length: 10 }, (_value, index) =>
        createJob(userId, {
          title: `Rejected Backend Role ${index}`,
          createdAt: new Date(Date.UTC(2026, 0, 2, 0, 0, index)),
        }),
      ),
    );
    for (const job of rejectedJobs) {
      await seedMatch(userId, job, { score: null, requirements: [], notSuitable: true });
    }

    const res = await alice.get('/api/matches');

    expect(res.status).toBe(200);
    const matches = (res.body as MatchesBody).data.matches;
    expect(matches).toHaveLength(199);
    const text = JSON.stringify(res.body);
    for (const job of rejectedJobs) {
      expect(text).not.toContain(job._id.toString());
      expect(text).not.toContain(job.title);
    }
  });

  it('sets outdated for changed preferences and changed job, and not for closing date changes', async () => {
    const { userId } = await seedPreferences(ALICE.email);
    const job = await createJob(userId);
    await seedMatch(userId, job);

    expect((await alice.get('/api/matches')).body).toMatchObject({
      data: { matches: [{ outdated: false }] },
    });

    // Changing the closing date does not change the content hash.
    await Job.updateOne({ _id: job._id }, { $set: { closingDate: new Date('2028-01-01T00:00:00Z') } });
    expect((await alice.get('/api/matches')).body).toMatchObject({
      data: { matches: [{ outdated: false }] },
    });

    // Changing the job text does.
    await Job.updateOne({ _id: job._id }, { $set: { description: 'A completely different role' } });
    expect((await alice.get('/api/matches')).body).toMatchObject({
      data: { matches: [{ outdated: true }] },
    });

    // Restore the job text and make sure a fresh match is current again; changing preferences then makes it outdated.
    await Job.updateOne({ _id: job._id }, { $set: { description: job.description } });
    await JobMatch.deleteMany({ userId });
    await seedMatch(userId, job);
    const prefsRes = await alice
      .post('/api/job-preferences')
      .send({ roles: ['Data scientist'], skills: ['Python'] });
    expect(prefsRes.status).toBe(200);
    expect((await alice.get('/api/matches')).body).toMatchObject({
      data: { matches: [{ outdated: true }] },
    });
  });

  it('keeps a tracked job in the list with its application', async () => {
    const { userId } = await seedPreferences(ALICE.email);
    const job = await createJob(userId);

    const save = await alice.post('/api/applications').send({ jobId: job._id.toString() });
    expect(save.status).toBe(201);
    await seedMatch(userId, job);

    const res = await alice.get('/api/matches');

    expect(res.status).toBe(200);
    const match = (res.body as MatchesBody).data.matches[0];
    expect(match?.job.application).toEqual({
      id: expect.any(String) as string,
      status: 'SAVED',
    });
  });

  it('reports a run older than 10 minutes as TIMEOUT and no longer blocks a new run', async () => {
    const clock = new Date('2026-12-21T10:00:00.000Z');
    const timed = await harness({ now: () => clock });
    const { userId } = await seedPreferences(ALICE.email);
    await seedKey(ALICE.email);
    const job = await createJob(userId);
    const oldRun = await seedRun(userId, {
      status: 'PROCESSING',
      active: true,
      createdAt: new Date(clock.getTime() - 11 * 60 * 1000),
      jobs: [copyOfJob(job)],
      totalJobs: 1,
    });

    const getRes = await timed.alice.get('/api/matches');

    expect(getRes.status).toBe(200);
    const run = (getRes.body as MatchesBody).data.run;
    expect(run).toMatchObject({
      id: oldRun._id.toString(),
      status: 'FAILED',
      incomplete: false,
      error: { code: 'TIMEOUT', message: expect.any(String) as string },
    });
    const stored = await storedRun(oldRun._id.toString());
    expect(stored.active).toBeUndefined();
    expect(stored.preferences).toBeNull();
    expect(stored.jobs).toEqual([]);

    const postRes = await timed.alice.post('/api/matches/runs');
    expect(postRes.status).toBe(202);
    const newRun = (postRes.body as MatchesBody).data.run;
    expect(newRun?.status).toBe('QUEUED');
    expect(newRun?.id).not.toBe(oldRun._id.toString());
  });

  it('does not time out a run that is still within 10 minutes', async () => {
    const clock = new Date('2026-12-21T10:00:00.000Z');
    const timed = await harness({ now: () => clock });
    const { userId } = await seedPreferences(ALICE.email);
    await seedRun(userId, {
      status: 'PROCESSING',
      active: true,
      createdAt: new Date(clock.getTime() - 9 * 60 * 1000),
    });

    const res = await timed.alice.get('/api/matches');

    expect((res.body as MatchesBody).data.run?.status).toBe('PROCESSING');
    expect((res.body as MatchesBody).data.run?.error).toBeNull();
  });
});

describe('POST /api/matches/runs', () => {
  it('starts a QUEUED run with the copied preferences and job text, and answers 202', async () => {
    const { userId, preferences } = await seedPreferences(ALICE.email);
    await seedKey(ALICE.email);
    const longDescription = `${'x'.repeat(6500)} Node.js`;
    const job = await createJob(userId, { description: longDescription });

    const res = await alice.post('/api/matches/runs');

    expect(res.status).toBe(202);
    const body = res.body as MatchesBody;
    expect(Object.keys(body.data).sort()).toEqual(['available', 'matches', 'run']);
    expect('nothingNew' in body.data).toBe(false);
    expect(body.data.available).toBe(true);
    expect(body.data.matches).toEqual([]);
    const run = body.data.run;
    expect(run).toMatchObject({
      status: 'QUEUED',
      consideredJobs: 1,
      totalJobs: 0,
      scoredJobs: 0,
      incomplete: false,
      error: null,
    });
    expect(Object.keys(run ?? {}).sort()).toEqual([
      'consideredJobs',
      'createdAt',
      'error',
      'id',
      'incomplete',
      'scoredJobs',
      'status',
      'totalJobs',
    ]);
    expect(enqueued).toEqual([run?.id]);

    const stored = await storedRun(run?.id ?? '');
    expect(stored.active).toBe(true);
    expect(stored.consideredJobs).toBe(1);
    expect(stored.quickReadDone).toBe(false);
    expect(stored.preferencesHash).toBe(preferencesContentHash(preferences));
    expect(stored.preferences).toEqual(preferences);
    expect(stored.jobs).toHaveLength(1);
    expect(stored.jobs[0]?.jobId.toString()).toBe(job._id.toString());
    expect(stored.jobs[0]?.title).toBe(job.title);
    expect(stored.jobs[0]?.description?.length).toBe(6000);
    expect(stored.jobs[0]?.contentHash).toBe(jobContentHash(toJobContent(job)));
    expect(JSON.stringify(res.body)).not.toContain(userId);
  });

  it('answers 200 with the active run instead of starting another', async () => {
    await seedPreferences(ALICE.email);
    await seedKey(ALICE.email);
    await createJob(await userIdOf(ALICE.email));

    const first = await alice.post('/api/matches/runs');
    const second = await alice.post('/api/matches/runs');

    expect(first.status).toBe(202);
    expect(second.status).toBe(200);
    const firstRun = (first.body as MatchesBody).data.run;
    const secondBody = second.body as MatchesBody;
    expect(secondBody.data.run?.id).toBe(firstRun?.id);
    expect('nothingNew' in secondBody.data).toBe(false);
    expect(enqueued).toHaveLength(1);
    expect(await MatchRun.countDocuments()).toBe(1);
  });

  it('answers 200 nothingNew when no job is left, and does not count it towards the limit', async () => {
    await seedPreferences(ALICE.email);
    await seedKey(ALICE.email);

    for (let i = 0; i < 6; i += 1) {
      const res = await alice.post('/api/matches/runs');
      expect(res.status).toBe(200);
      const body = res.body as MatchesBody;
      expect(body.data).toMatchObject({ available: true, matches: [], run: null, nothingNew: true });
    }
    expect(await MatchRun.countDocuments()).toBe(0);
    expect(enqueued).toEqual([]);

    await createJob(await userIdOf(ALICE.email));
    const started = await alice.post('/api/matches/runs');
    expect(started.status).toBe(202);
  });

  it('requires saved preferences (409 PREFERENCES_REQUIRED)', async () => {
    await seedKey(ALICE.email);
    await createJob(await userIdOf(ALICE.email));

    const res = await alice.post('/api/matches/runs');

    expect(res.status).toBe(409);
    expect((res.body as ErrorBody).error.code).toBe('PREFERENCES_REQUIRED');
    expect(await MatchRun.countDocuments()).toBe(0);
    expect(enqueued).toEqual([]);
  });

  it.each(['missing', 'REJECTED'] as const)(
    'requires a working key (409 AI_KEY_REQUIRED) when the key is %s',
    async (keyState) => {
      await seedPreferences(ALICE.email);
      if (keyState === 'REJECTED') {
        await seedKey(ALICE.email, 'REJECTED');
      }
      await createJob(await userIdOf(ALICE.email));

      const res = await alice.post('/api/matches/runs');

      expect(res.status).toBe(409);
      expect((res.body as ErrorBody).error.code).toBe('AI_KEY_REQUIRED');
      expect(await MatchRun.countDocuments()).toBe(0);
      expect(enqueued).toEqual([]);
    },
  );

  it('enforces 5 runs in 24 hours, counting only runs from the last 24 hours', async () => {
    const { userId } = await seedPreferences(ALICE.email);
    await seedKey(ALICE.email);
    await createJob(userId);
    const now = new Date();
    for (let i = 0; i < 5; i += 1) {
      await seedRun(userId, {
        status: 'COMPLETED',
        active: false,
        createdAt: new Date(now.getTime() - (i + 1) * 1000),
      });
    }

    const limited = await alice.post('/api/matches/runs');

    expect(limited.status).toBe(429);
    expect((limited.body as ErrorBody).error.code).toBe('MATCH_LIMIT_REACHED');
    expect(await MatchRun.countDocuments()).toBe(5);
    expect(enqueued).toEqual([]);

    // Move all five runs beyond 24 hours: a new run is allowed.
    const old = new Date(now.getTime() - 25 * 60 * 60 * 1000);
    await MatchRun.collection.updateMany(
      { userId: new Types.ObjectId(userId) },
      { $set: { createdAt: old, updatedAt: old } },
    );
    const started = await alice.post('/api/matches/runs');
    expect(started.status).toBe(202);
  });

  it('checks availability first and preferences before the key', async () => {
    const off = await harness({ encryptionSecret: null, queue: null });
    const unavailable = await off.alice.post('/api/matches/runs');
    expect(unavailable.status).toBe(503);
    expect((unavailable.body as ErrorBody).error.code).toBe('MATCHING_UNAVAILABLE');

    const noPrefsNoKey = await alice.post('/api/matches/runs');
    expect(noPrefsNoKey.status).toBe(409);
    expect((noPrefsNoKey.body as ErrorBody).error.code).toBe('PREFERENCES_REQUIRED');

    await seedPreferences(ALICE.email);
    const noKey = await alice.post('/api/matches/runs');
    expect(noKey.status).toBe(409);
    expect((noKey.body as ErrorBody).error.code).toBe('AI_KEY_REQUIRED');
  });

  it('answers 200 with the active run before checking the limit', async () => {
    const { userId } = await seedPreferences(ALICE.email);
    await seedKey(ALICE.email);
    const now = new Date();
    for (let i = 0; i < 4; i += 1) {
      await seedRun(userId, {
        status: 'COMPLETED',
        active: false,
        createdAt: new Date(now.getTime() - (i + 1) * 1000),
      });
    }
    const activeRun = await seedRun(userId, {
      status: 'QUEUED',
      active: true,
      createdAt: now,
      totalJobs: 1,
    });

    const res = await alice.post('/api/matches/runs');

    expect(res.status).toBe(200);
    expect((res.body as MatchesBody).data.run?.id).toBe(activeRun._id.toString());
  });

  it('checks the limit before shortlisting, so nothingNew is not returned at the limit', async () => {
    const { userId } = await seedPreferences(ALICE.email);
    await seedKey(ALICE.email);
    const now = new Date();
    for (let i = 0; i < 5; i += 1) {
      await seedRun(userId, {
        status: 'COMPLETED',
        active: false,
        createdAt: new Date(now.getTime() - (i + 1) * 1000),
      });
    }

    const res = await alice.post('/api/matches/runs');

    expect(res.status).toBe(429);
    expect((res.body as ErrorBody).error.code).toBe('MATCH_LIMIT_REACHED');
  });

  it.each([
    ['no secret', { encryptionSecret: null }],
    ['no queue', { queue: null }],
  ] as const)('answers 503 MATCHING_UNAVAILABLE (%s)', async (_label, options) => {
    const off = await harness(options);
    await seedPreferences(ALICE.email);
    await seedKey(ALICE.email);
    await createJob(await userIdOf(ALICE.email));

    const res = await off.alice.post('/api/matches/runs');

    expect(res.status).toBe(503);
    expect((res.body as ErrorBody).error.code).toBe('MATCHING_UNAVAILABLE');
    expect(await MatchRun.countDocuments()).toBe(0);
  });

  it('marks the run FAILED QUEUE_UNAVAILABLE and answers 503 when queueing fails', async () => {
    await seedPreferences(ALICE.email);
    await seedKey(ALICE.email);
    await createJob(await userIdOf(ALICE.email));
    enqueueFailure = new Error('connect ECONNREFUSED redis://:s3cret-pass@redis.internal:6379');

    const res = await alice.post('/api/matches/runs');

    expect(res.status).toBe(503);
    expect((res.body as ErrorBody).error.code).toBe('MATCHING_UNAVAILABLE');
    expect(JSON.stringify(res.body)).not.toContain('s3cret-pass');
    const stored = await MatchRun.findOne({}).select('+preferences +jobs').lean<MatchRunDocument>();
    expect(stored).toMatchObject({ status: 'FAILED', errorCode: 'QUEUE_UNAVAILABLE', scoredJobs: 0 });
    expect(stored?.active).toBeUndefined();
    expect(stored?.preferences).toBeNull();
    expect(stored?.jobs).toEqual([]);
    expect(enqueued).toEqual([]);

    const getRes = await alice.get('/api/matches');
    const run = (getRes.body as MatchesBody).data.run;
    expect(run).toMatchObject({
      status: 'FAILED',
      error: { code: 'QUEUE_UNAVAILABLE', message: expect.any(String) as string },
    });
    expect(run?.error?.message).not.toContain('s3cret-pass');
  });

  it('lets only one of two simultaneous starts create a run; the loser answers 200 with the winner', async () => {
    await seedPreferences(ALICE.email);
    await seedKey(ALICE.email);
    await createJob(await userIdOf(ALICE.email));

    const responses = await Promise.all([
      alice.post('/api/matches/runs'),
      alice.post('/api/matches/runs'),
    ]);

    expect(responses.map((res) => res.status).sort()).toEqual([200, 202]);
    const runs = responses.map((res) => (res.body as MatchesBody).data.run);
    expect(runs[0]?.id).toBe(runs[1]?.id);
    expect(await MatchRun.countDocuments()).toBe(1);
    expect(enqueued).toHaveLength(1);
  });

  it('never shows one user another user\'s run or matches', async () => {
    const aliceId = await userIdOf(ALICE.email);
    const bobId = await userIdOf(BOB.email);
    await seedPreferences(ALICE.email);
    await seedPreferences(BOB.email);
    await seedKey(ALICE.email);
    await seedKey(BOB.email);
    const job = await createJob(bobId);
    const bobRun = await seedRun(bobId, {
      status: 'COMPLETED',
      active: false,
      jobs: [copyOfJob(job)],
      totalJobs: 1,
      scoredJobs: 1,
    });
    await seedMatch(bobId, job, { score: 90 });

    const aliceGet = await alice.get('/api/matches');
    expect((aliceGet.body as MatchesBody).data).toEqual({
      available: true,
      matches: [],
      run: null,
    });
    const alicePost = await alice.post('/api/matches/runs');
    expect(alicePost.status).toBe(202);
    const aliceRunId = (alicePost.body as MatchesBody).data.run?.id;
    expect(aliceRunId).not.toBe(bobRun._id.toString());
    expect(JSON.stringify(alicePost.body)).not.toContain(bobRun._id.toString());
    expect(JSON.stringify(aliceGet.body)).not.toContain(bobRun._id.toString());

    const bobGet = await bob.get('/api/matches');
    expect((bobGet.body as MatchesBody).data.run?.id).toBe(bobRun._id.toString());
    expect((bobGet.body as MatchesBody).data.matches).toHaveLength(1);
    expect(await MatchRun.countDocuments({ userId: aliceId })).toBe(1);
  });
});

describe('visibility and security', () => {
  it('never scores or returns someone else\'s PRIVATE job', async () => {
    const bobId = await userIdOf(BOB.email);
    const { userId: aliceId } = await seedPreferences(ALICE.email);
    await seedKey(ALICE.email);
    const job = await createJob(bobId, { visibility: 'PRIVATE', title: 'Secret Backend Role' });
    await seedMatch(aliceId, job);

    const getRes = await alice.get('/api/matches');
    expect((getRes.body as MatchesBody).data.matches).toEqual([]);
    expectNoJobLeak(getRes.body, job);

    const postRes = await alice.post('/api/matches/runs');
    expect(postRes.status).toBe(200);
    expect((postRes.body as MatchesBody).data.nothingNew).toBe(true);
  });

  it('never scores the user\'s own PRIVATE job and never leaks it to others', async () => {
    const { userId: aliceId } = await seedPreferences(ALICE.email);
    const bobId = await seedKey(BOB.email);
    const job = await createJob(aliceId, { visibility: 'PRIVATE', title: 'My Private Backend Job' });
    await seedKey(ALICE.email);
    await seedPreferences(BOB.email);
    await seedMatch(bobId, job);

    const alicePost = await alice.post('/api/matches/runs');
    expect(alicePost.status).toBe(200);
    expect((alicePost.body as MatchesBody).data.nothingNew).toBe(true);

    const bobGet = await bob.get('/api/matches');
    expect((bobGet.body as MatchesBody).data.matches).toEqual([]);
    expectNoJobLeak(bobGet.body, job);
  });

  it('shows a community job to active members, hides it from non-members and pending members, and names only their communities', async () => {
    const bobId = await userIdOf(BOB.email);
    const aliceId = await seedPreferences(ALICE.email).then((value) => value.userId);
    const carolId = await seedPreferences(CAROL.email).then((value) => value.userId);
    await seedPreferences(BOB.email);
    await seedKey(ALICE.email);
    await seedKey(CAROL.email);

    const first = await createCommunity(bobId, 'First Community');
    const second = await createCommunity(bobId, 'Second Community');
    await addMembership(first._id, bobId, 'ACTIVE', 'MODERATOR');
    await addMembership(first._id, aliceId, 'ACTIVE');
    const pending = await addMembership(first._id, carolId, 'PENDING');

    const job = await createJob(bobId, {
      visibility: 'COMMUNITY',
      communityIds: [first._id, second._id],
      title: 'Community Backend Role',
    });
    await seedMatch(aliceId, job);
    await seedMatch(bobId, job);
    await seedMatch(carolId, job);

    const aliceGet = await alice.get('/api/matches');
    const aliceMatch = (aliceGet.body as MatchesBody).data.matches[0];
    expect(aliceMatch?.job.communities).toEqual([
      { id: first._id.toString(), name: 'First Community' },
    ]);

    const bobGet = await bob.get('/api/matches');
    expect((bobGet.body as MatchesBody).data.matches[0]?.job.communities).toEqual([
      { id: first._id.toString(), name: 'First Community' },
      { id: second._id.toString(), name: 'Second Community' },
    ]);

    const carolGet = await carol.get('/api/matches');
    expect((carolGet.body as MatchesBody).data.matches).toEqual([]);
    expectNoJobLeak(carolGet.body, job, ['First Community', 'Second Community']);

    await JobMatch.deleteMany({ userId: carolId });
    const pendingPost = await carol.post('/api/matches/runs');
    expect(pendingPost.status).toBe(200);
    expect((pendingPost.body as MatchesBody).data.nothingNew).toBe(true);

    await CommunityMembership.updateOne({ _id: pending._id }, { $set: { status: 'ACTIVE' } });
    const activePost = await carol.post('/api/matches/runs');
    expect(activePost.status).toBe(202);
    expect((activePost.body as MatchesBody).data.run?.consideredJobs).toBe(1);
    expect((activePost.body as MatchesBody).data.run?.totalJobs).toBe(0);
  });

  it('hides a match when the person leaves the community', async () => {
    const bobId = await userIdOf(BOB.email);
    const { userId: aliceId } = await seedPreferences(ALICE.email);
    const community = await createCommunity(bobId);
    const membership = await addMembership(community._id, aliceId, 'ACTIVE');
    const job = await createJob(bobId, {
      visibility: 'COMMUNITY',
      communityIds: [community._id],
      title: 'Community Role Secret',
    });
    await seedMatch(aliceId, job);

    expect((await alice.get('/api/matches')).body).toMatchObject({
      data: { matches: [{ job: { id: job._id.toString() } }] },
    });

    await CommunityMembership.deleteOne({ _id: membership._id });
    const res = await alice.get('/api/matches');

    expect((res.body as MatchesBody).data.matches).toEqual([]);
    expectNoJobLeak(res.body, job, ['Placement Batch 2027']);
  });

  it('hides a match when the job is made private or deleted', async () => {
    const bobId = await userIdOf(BOB.email);
    const { userId: aliceId } = await seedPreferences(ALICE.email);
    const privateJob = await createJob(bobId, { title: 'Made Private Role' });
    const deletedJob = await createJob(bobId, { title: 'Deleted Secret Role' });
    await seedMatch(aliceId, privateJob);
    await seedMatch(aliceId, deletedJob);

    await Job.updateOne({ _id: privateJob._id }, { $set: { visibility: 'PRIVATE' } });
    await Job.updateOne({ _id: deletedJob._id }, { $set: { deletedAt: new Date() } });
    const res = await alice.get('/api/matches');

    expect((res.body as MatchesBody).data.matches).toEqual([]);
    expectNoJobLeak(res.body, privateJob);
    expectNoJobLeak(res.body, deletedJob);
  });

  it('treats a job closing today (UTC) as open and one closing yesterday as closed', async () => {
    const { userId } = await seedPreferences(ALICE.email);
    await seedKey(ALICE.email);
    const now = new Date();
    const todayUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const yesterdayUtc = new Date(todayUtc.getTime() - 24 * 60 * 60 * 1000);
    const todayJob = await createJob(userId, {
      title: 'Closing Today Backend Role',
      company: 'Open Company',
      description: 'Today is still open',
      closingDate: todayUtc,
    });
    const yesterdayJob = await createJob(userId, {
      title: 'Closing Yesterday Backend Role',
      company: 'Closed Company',
      description: 'Yesterday has closed',
      closingDate: yesterdayUtc,
    });
    await seedMatch(userId, todayJob);
    await seedMatch(userId, yesterdayJob);

    const getRes = await alice.get('/api/matches');
    expect((getRes.body as MatchesBody).data.matches.map((match) => match.job.id)).toEqual([
      todayJob._id.toString(),
    ]);
    expectNoJobLeak(getRes.body, yesterdayJob);

    await JobMatch.deleteMany({ userId });
    const todayOnly = await alice.post('/api/matches/runs');
    expect(todayOnly.status).toBe(202);
    expect((todayOnly.body as MatchesBody).data.run?.consideredJobs).toBe(1);
    expect((todayOnly.body as MatchesBody).data.run?.totalJobs).toBe(0);
  });

  it('does not score a tracked job again, and includes a tracked job in the shortlist exclusion', async () => {
    const { userId } = await seedPreferences(ALICE.email);
    await seedKey(ALICE.email);
    const tracked = await createJob(userId, { title: 'Tracked Backend Role' });
    const save = await alice.post('/api/applications').send({ jobId: tracked._id.toString() });
    expect(save.status).toBe(201);

    const res = await alice.post('/api/matches/runs');

    expect(res.status).toBe(200);
    expect((res.body as MatchesBody).data.nothingNew).toBe(true);
  });

  it('handles C++, C#, .NET, Node.js, Go, R and multi-word skills in the candidate query and shortlist', async () => {
    const { userId } = await seedPreferences(ALICE.email, {
      roles: ['Backend developer'],
      skills: ['C++', 'C#', '.NET', 'Node.js', 'Go', 'R', 'Machine Learning'],
    });
    await seedKey(ALICE.email);
    const special = await createJob(userId, {
      title: 'C++ and .NET Developer',
      skills: ['C++', 'C#', '.NET', 'Node.js'],
      description: 'Go, R, and Machine Learning experience.',
    });
    await createJob(userId, {
      title: 'JavaScript Engineer',
      skills: ['JavaScript'],
      description: 'React only',
    });

    const res = await alice.post('/api/matches/runs');

    expect(res.status).toBe(202);
    expect((res.body as MatchesBody).data.run?.consideredJobs).toBe(1);
    expect((res.body as MatchesBody).data.run?.totalJobs).toBe(0);
    const stored = await storedRun((res.body as MatchesBody).data.run?.id ?? '');
    expect(stored.jobs.map((job) => job.jobId.toString())).toEqual([special._id.toString()]);
  });

  it('deleting job preferences cancels an active run, removes its copies and deletes the matches', async () => {
    const { userId } = await seedPreferences(ALICE.email);
    await seedKey(ALICE.email);
    const job = await createJob(userId);
    const started = await alice.post('/api/matches/runs');
    expect(started.status).toBe(202);
    const runId = (started.body as MatchesBody).data.run?.id ?? '';
    await seedMatch(userId, job);

    const res = await alice.delete('/api/job-preferences');

    expect(res.status).toBe(200);
    expect(await JobPreferences.countDocuments({ userId })).toBe(0);
    expect(await JobMatch.countDocuments({ userId })).toBe(0);
    const stored = await storedRun(runId);
    expect(stored).toMatchObject({ status: 'FAILED', errorCode: 'CANCELLED' });
    expect(stored.active).toBeUndefined();
    expect(stored.preferences).toBeNull();
    expect(stored.jobs).toEqual([]);

    const getRes = await alice.get('/api/matches');
    expect((getRes.body as MatchesBody).data).toMatchObject({
      matches: [],
      run: {
        id: runId,
        status: 'FAILED',
        error: { code: 'CANCELLED', message: expect.any(String) as string },
      },
    });
  });
});

describe('ranking every job by keywords and meaning', () => {
  it('chooses a job in other words by its vector, leaves out an unrelated one, and still finds a job without a vector by keywords', async () => {
    configureSearchIndex(embeddingService);
    const { userId, preferences } = await seedPreferences(ALICE.email);
    await seedKey(ALICE.email);
    await seedPreferencesVector(userId, preferences, unitVector(0));

    const semantic = await createJob(userId, {
      title: 'Server-side engineer',
      description: 'Build REST services with Express and Kubernetes.',
      skills: ['Kubernetes'],
    });
    const unrelated = await createJob(userId, {
      title: 'HR Executive',
      description: 'Recruitment, payroll and office administration.',
      skills: ['Payroll'],
    });
    const keywordOnly = await createJob(userId, {
      title: 'Backend Engineer',
      description: 'Build APIs with Node.js.',
      skills: ['Node.js'],
    });
    await seedJobVector(semantic, unitVector(0));
    await seedJobVector(unrelated, unitVector(1));

    const res = await alice.post('/api/matches/runs');

    expect(res.status).toBe(202);
    const body = res.body as MatchesBody;
    expect(body.data.run?.consideredJobs).toBe(2);
    expect(body.data.run?.totalJobs).toBe(0);
    const stored = await storedRun(body.data.run?.id ?? '');
    expect(stored.jobs.map((job) => job.jobId.toString())).toEqual(
      expect.arrayContaining([semantic._id.toString(), keywordOnly._id.toString()]),
    );
    expect(stored.jobs.map((job) => job.jobId.toString())).not.toContain(unrelated._id.toString());

    // The keyword-only job had no vector; a pending vector request was stored for it.
    const requested = await SearchVector.findOne({ kind: 'JOB', ownerId: keywordOnly._id }).lean();
    expect(requested?.text).toContain('Backend Engineer');
    expect(requested?.vector).toBeNull();
  });

  it('considers more than 500 candidates and picks the best one even when it is the oldest', async () => {
    const { userId } = await seedPreferences(ALICE.email, {
      roles: ['Backend developer'],
      skills: ['Node.js', 'MongoDB'],
    });
    await seedKey(ALICE.email);
    const oldest = new Types.ObjectId();
    const docs = Array.from({ length: 510 }, (_value, index) => ({
      _id: index === 0 ? oldest : new Types.ObjectId(),
      title: 'Backend Developer',
      company: 'Acme',
      description: 'Build APIs with Node.js.',
      sourceUrl: `https://example.com/job-${index}`,
      location: 'Remote',
      employmentType: 'Full-time',
      skills: index === 0 ? ['Node.js', 'MongoDB'] : ['Node.js'],
      visibility: 'PUBLIC',
      createdBy: new Types.ObjectId(userId),
      createdAt: index === 0 ? new Date('2020-01-01T00:00:00Z') : new Date(Date.UTC(2026, 0, 1, 0, 0, index)),
      updatedAt: index === 0 ? new Date('2020-01-01T00:00:00Z') : new Date(Date.UTC(2026, 0, 1, 0, 0, index)),
    }));
    await Job.insertMany(docs);

    const res = await alice.post('/api/matches/runs');

    expect(res.status).toBe(202);
    const body = res.body as MatchesBody;
    expect(body.data.run?.consideredJobs).toBe(100);
    expect(body.data.run?.totalJobs).toBe(0);
    const stored = await storedRun(body.data.run?.id ?? '');
    expect(stored.jobs[0]?.jobId.toString()).toBe(oldest.toString());
    expect(stored.jobs).toHaveLength(100);
  });

  it('applies the matching visibility rule to every kind of job on the new path', async () => {
    const bobId = await userIdOf(BOB.email);
    const { userId: aliceId } = await seedPreferences(ALICE.email);
    await seedKey(ALICE.email);
    await seedPreferences(BOB.email);
    const activeCommunity = await createCommunity(bobId, 'Active Community');
    const otherCommunity = await createCommunity(bobId, 'Other Community');
    const pendingCommunity = await createCommunity(bobId, 'Pending Community');
    await addMembership(activeCommunity._id, aliceId, 'ACTIVE');
    await addMembership(pendingCommunity._id, aliceId, 'PENDING');

    const activeJob = await createJob(bobId, {
      title: 'Backend Engineer',
      visibility: 'COMMUNITY',
      communityIds: [activeCommunity._id],
    });
    await createJob(bobId, {
      title: 'Backend Engineer',
      visibility: 'COMMUNITY',
      communityIds: [otherCommunity._id],
    });
    await createJob(bobId, {
      title: 'Backend Engineer',
      visibility: 'COMMUNITY',
      communityIds: [pendingCommunity._id],
    });
    await createJob(bobId, { title: 'Backend Engineer', visibility: 'PRIVATE' });
    await createJob(aliceId, { title: 'Backend Engineer', visibility: 'PRIVATE' });
    await createJob(bobId, { title: 'Backend Engineer', deletedAt: new Date() });
    await createJob(bobId, {
      title: 'Backend Engineer',
      closingDate: new Date(Date.UTC(2020, 0, 1)),
    });
    const tracked = await createJob(bobId, { title: 'Backend Engineer' });
    expect((await alice.post('/api/applications').send({ jobId: tracked._id.toString() })).status).toBe(201);
    const openPublic = await createJob(bobId, { title: 'Backend Engineer' });

    const res = await alice.post('/api/matches/runs');

    expect(res.status).toBe(202);
    const body = res.body as MatchesBody;
    expect(body.data.run?.consideredJobs).toBe(2);
    expect(body.data.run?.totalJobs).toBe(0);
    const stored = await storedRun(body.data.run?.id ?? '');
    expect(stored.jobs.map((job) => job.jobId.toString()).sort()).toEqual(
      [activeJob._id.toString(), openPublic._id.toString()].sort(),
    );
  });

  it(
    'does not copy a job into the run when it becomes PRIVATE between ranking and creating the run',
    async () => {
      configureSearchIndex(embeddingService);
      const { userId } = await seedPreferences(ALICE.email);
      await seedKey(ALICE.email);
      const hidden = await createJob(userId, { title: 'Backend Engineer' });
      const visible = await createJob(userId, { title: 'Backend Engineer' });
      setTimeout(() => {
        void Job.updateOne({ _id: hidden._id }, { $set: { visibility: 'PRIVATE' } }).exec();
      }, 100);

      const res = await alice.post('/api/matches/runs');

      expect(res.status).toBe(202);
      expect((await Job.findById(hidden._id).lean())?.visibility).toBe('PRIVATE');
      const body = res.body as MatchesBody;
      expect(body.data.run?.consideredJobs).toBe(1);
      expect(body.data.run?.totalJobs).toBe(0);
      const stored = await storedRun(body.data.run?.id ?? '');
      expect(stored.jobs.map((job) => job.jobId.toString())).toEqual([visible._id.toString()]);
    },
    15_000,
  );

  it(
    'ranks by keywords alone when the preferences vector does not arrive in time',
    async () => {
      configureSearchIndex(embeddingService);
      const { userId } = await seedPreferences(ALICE.email);
      await seedKey(ALICE.email);
      const semantic = await createJob(userId, {
        title: 'Server-side engineer',
        description: 'Build REST services with Express and Kubernetes.',
        skills: ['Kubernetes'],
      });
      const keywordOnly = await createJob(userId, {
        title: 'Backend Engineer',
        description: 'Build APIs with Node.js.',
        skills: ['Node.js'],
      });
      await seedJobVector(semantic, unitVector(0));

      const res = await alice.post('/api/matches/runs');

      expect(res.status).toBe(202);
      const body = res.body as MatchesBody;
      expect(body.data.run?.consideredJobs).toBe(1);
      expect(body.data.run?.totalJobs).toBe(0);
      const stored = await storedRun(body.data.run?.id ?? '');
      expect(stored.jobs.map((job) => job.jobId.toString())).toEqual([keywordOnly._id.toString()]);
    },
    15_000,
  );

  it('copies the first 100 jobs ranked by similarity when there are more candidates', async () => {
    configureSearchIndex(embeddingService);
    const { userId, preferences } = await seedPreferences(ALICE.email);
    await seedKey(ALICE.email);
    await seedPreferencesVector(userId, preferences, unitVector(0));
    const docs = Array.from({ length: 120 }, (_value, index) => ({
      _id: new Types.ObjectId(),
      title: `Backend Engineer ${index}`,
      company: 'Acme',
      description: `Build APIs with Node.js ${index}.`,
      sourceUrl: `https://example.com/ranked-${index}`,
      location: 'Remote',
      employmentType: 'Full-time',
      skills: ['Node.js'],
      visibility: 'PUBLIC' as const,
      createdBy: new Types.ObjectId(userId),
      createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, index)),
      updatedAt: new Date(Date.UTC(2026, 0, 1, 0, 0, index)),
    }));
    const inserted = await Job.insertMany(docs);
    await SearchVector.insertMany(
      inserted.map((job, index) => {
        const vector = new Float32Array(384);
        vector[0] = 0.95 - index * 0.002;
        return {
          kind: 'JOB' as const,
          ownerId: job._id,
          contentHash: embeddingService.hashText(
            buildJobSearchText({
              _id: job._id,
              title: job.title,
              skills: job.skills,
              employmentType: job.employmentType,
              location: job.location,
              description: job.description,
              visibility: job.visibility,
            }),
          ),
          text: null,
          vector: encodeVector(vector),
        };
      }),
    );

    const res = await alice.post('/api/matches/runs');

    expect(res.status).toBe(202);
    const body = res.body as MatchesBody;
    expect(body.data.run?.consideredJobs).toBe(100);
    expect(body.data.run?.totalJobs).toBe(0);
    const stored = await storedRun(body.data.run?.id ?? '');
    expect(stored.jobs).toHaveLength(100);
    expect(stored.jobs.map((job) => job.jobId.toString())).toEqual(
      inserted.slice(0, 100).map((job) => job._id.toString()),
    );
    expect(stored.jobs.map((job) => job.jobId.toString())).not.toContain(
      inserted[100]?._id.toString(),
    );
  }, 15_000);
});

describe('hardening', () => {
  it('cancels a just-created run when the preferences disappeared at that moment', async () => {
    const { userId } = await seedPreferences(ALICE.email);
    await seedKey(ALICE.email);
    await createJob(userId);
    const existsSpy = vi.spyOn(JobPreferences, 'exists').mockReturnValue({
      then: (resolve: (value: null) => void, reject?: (reason: unknown) => void) => {
        void JobPreferences.deleteOne({ userId }).then(
          () => resolve(null),
          (error: unknown) => reject?.(error),
        );
      },
    } as unknown as ReturnType<typeof JobPreferences.exists>);

    try {
      const res = await alice.post('/api/matches/runs');
      expect(res.status).toBe(409);
      expect((res.body as ErrorBody).error.code).toBe('PREFERENCES_REQUIRED');
    } finally {
      existsSpy.mockRestore();
    }

    expect(enqueued).toEqual([]);
    const runs = await MatchRun.find({}).select('+preferences +jobs').lean<MatchRunDocument[]>();
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ status: 'FAILED', errorCode: 'CANCELLED' });
    expect(runs[0]?.active).toBeUndefined();
    expect(runs[0]?.preferences).toBeNull();
    expect(runs[0]?.jobs).toEqual([]);
  });

  it('reports a changed job as outdated on polling without reading descriptions of unchanged old jobs', async () => {
    const { userId } = await seedPreferences(ALICE.email);
    const oldDate = new Date('2025-01-01T00:00:00Z');
    const unchanged = await createJob(userId, { title: 'Unchanged Backend Role' });
    const changed = await createJob(userId, { title: 'Changed Backend Role' });
    await Job.collection.updateMany(
      { _id: { $in: [unchanged._id, changed._id] } },
      { $set: { createdAt: oldDate, updatedAt: oldDate } },
    );
    const scoredAt = new Date();
    await seedMatch(userId, unchanged, { scoredAt });
    await seedMatch(userId, changed, { scoredAt });
    await Job.updateOne({ _id: changed._id }, { $set: { description: 'A completely different role' } });

    interface CapturedFind {
      filter: unknown;
      projections: unknown[];
    }
    const originalFind = Job.find.bind(Job);
    const calls: CapturedFind[] = [];
    const findSpy = vi.spyOn(Job, 'find').mockImplementation((...args: unknown[]) => {
      const call: CapturedFind = { filter: args[0], projections: [] };
      calls.push(call);
      const query = (originalFind as (...a: unknown[]) => ReturnType<typeof Job.find>)(...args);
      const originalSelect = query.select.bind(query);
      query.select = ((value: unknown) => {
        call.projections.push(value);
        return originalSelect(value as never);
      }) as typeof query.select;
      return query;
    });

    let res;
    try {
      res = await alice.get('/api/matches');
    } finally {
      findSpy.mockRestore();
    }

    expect(res.status).toBe(200);
    const matches = (res.body as MatchesBody).data.matches;
    const byId = new Map(matches.map((match) => [match.job.id, match]));
    expect(byId.get(unchanged._id.toString())?.outdated).toBe(false);
    expect(byId.get(changed._id.toString())?.outdated).toBe(true);

    expect(calls[0]?.projections).toContain('-description');
    const contentCall = calls.find((call) => {
      const filter = call.filter as { _id?: { $in?: string[] } };
      return filter._id?.$in?.includes(changed._id.toString()) === true &&
        filter._id.$in.includes(unchanged._id.toString()) === false;
    });
    expect(contentCall).toBeDefined();
    expect(contentCall?.projections ?? []).not.toContain('-description');
  });

  it('starts two users’ runs at the same time without mixing them up', async () => {
    const { userId: aliceId } = await seedPreferences(ALICE.email);
    const { userId: bobId } = await seedPreferences(BOB.email);
    await seedKey(ALICE.email);
    await seedKey(BOB.email);
    await createJob(aliceId, { visibility: 'PUBLIC', title: 'Backend Engineer' });

    const [aliceRes, bobRes] = await Promise.all([
      alice.post('/api/matches/runs'),
      bob.post('/api/matches/runs'),
    ]);

    expect(aliceRes.status).toBe(202);
    expect(bobRes.status).toBe(202);
    const aliceRunId = (aliceRes.body as MatchesBody).data.run?.id;
    const bobRunId = (bobRes.body as MatchesBody).data.run?.id;
    expect(aliceRunId).toBeDefined();
    expect(bobRunId).toBeDefined();
    expect(aliceRunId).not.toBe(bobRunId);
    expect(enqueued.sort()).toEqual([aliceRunId, bobRunId].sort());
    expect(await MatchRun.countDocuments()).toBe(2);
    expect(await MatchRun.countDocuments({ userId: aliceId })).toBe(1);
    expect(await MatchRun.countDocuments({ userId: bobId })).toBe(1);
  });

  it('applies a separate rate limit of 20 runs per 15 minutes per user to POST /api/matches/runs', async () => {
    expect(DEFAULT_RATE_LIMITS.matchingRuns).toEqual({ windowMs: 15 * 60 * 1000, max: 20 });
    const limitedApp = createApp({
      matching: { encryptionSecret: SECRET, queue },
      rateLimit: {
        ...DEFAULT_RATE_LIMITS,
        matchingRuns: { windowMs: 60 * 1000, max: 2 },
      },
    });
    registerFakeGoogleStrategy();
    const limitedAlice = await loginAgent(limitedApp, ALICE);
    const { userId } = await seedPreferences(ALICE.email);
    await seedKey(ALICE.email);
    await createJob(userId);

    const first = await limitedAlice.post('/api/matches/runs');
    const second = await limitedAlice.post('/api/matches/runs');
    const third = await limitedAlice.post('/api/matches/runs');

    expect(first.status).toBe(202);
    expect(second.status).toBe(200);
    expect(third.status).toBe(429);
    expect((third.body as ErrorBody).error.code).toBe('RATE_LIMITED');
  });

  it('returns limitedByExperience from the matches endpoint', async () => {
    const { userId } = await seedPreferences(ALICE.email);
    const job = await createJob(userId, { title: 'Limited Backend Role' });
    await seedMatch(userId, job, { score: 59, limitedByExperience: true });

    const res = await alice.get('/api/matches');

    expect(res.status).toBe(200);
    expect((res.body as MatchesBody).data.matches[0]).toMatchObject({
      score: 59,
      limitedByExperience: true,
    });
  });

  it('skips jobs with a current match and a second run goes on to the next jobs', async () => {
    const { userId } = await seedPreferences(ALICE.email);
    await seedKey(ALICE.email);
    const jobs = await Promise.all(
      Array.from({ length: 125 }, (_value, index) =>
        createJob(userId, {
          title: 'Backend Engineer',
          skills: ['Node.js'],
          createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, index)),
        }),
      ),
    );
    const first = await alice.post('/api/matches/runs');
    expect(first.status).toBe(202);
    const firstRunId = (first.body as MatchesBody).data.run?.id ?? '';
    expect((first.body as MatchesBody).data.run?.consideredJobs).toBe(100);
    const firstRun = await storedRun(firstRunId);
    const firstIds = firstRun.jobs.map((job) => job.jobId.toString());
    expect(firstIds).toHaveLength(100);

    // Finish the first run as if its first 20 jobs were scored; the other 80 were not chosen.
    await MatchRun.updateOne(
      { _id: firstRunId },
      { $set: { status: 'COMPLETED', scoredJobs: 20, preferences: null, jobs: [] }, $unset: { active: 1 } },
    );
    const scoredIds = firstIds.slice(0, 20);
    const firstJobs = await Job.find({ _id: { $in: scoredIds } });
    for (const job of firstJobs) {
      await seedMatch(userId, job);
    }

    const second = await alice.post('/api/matches/runs');
    expect(second.status).toBe(202);
    const secondRunId = (second.body as MatchesBody).data.run?.id ?? '';
    expect((second.body as MatchesBody).data.run?.consideredJobs).toBe(100);
    const secondRun = await storedRun(secondRunId);
    const secondIds = secondRun.jobs.map((job) => job.jobId.toString());
    expect(secondIds).toHaveLength(100);
    expect(secondIds.some((id) => scoredIds.includes(id))).toBe(false);
    // The 80 unchosen jobs of the first run and the 20 that were beyond the first 100 come again.
    expect(secondIds).toEqual(expect.arrayContaining(firstIds.slice(20)));
    expect(secondIds).toHaveLength(100);
    expect(secondIds.filter((id) => firstIds.includes(id))).toHaveLength(80);
    expect(secondIds.filter((id) => !firstIds.includes(id))).toHaveLength(20);
    expect(jobs).toHaveLength(125);
  });

  it('counts a job remembered as not suitable as a current match, until preferences or job text change', async () => {
    const { userId, preferences } = await seedPreferences(ALICE.email);
    await seedKey(ALICE.email);
    const rejected = await createJob(userId, {
      title: 'Rejected Backend Role',
      createdAt: new Date('2026-12-20T10:00:00Z'),
    });
    const other = await createJob(userId, {
      title: 'Other Backend Role',
      createdAt: new Date('2026-12-19T10:00:00Z'),
    });
    await seedMatch(userId, rejected, {
      score: null,
      requirements: [],
      notSuitable: true,
      preferencesHash: preferencesContentHash(preferences),
    });

    const first = await alice.post('/api/matches/runs');
    expect(first.status).toBe(202);
    const firstBody = first.body as MatchesBody;
    expect(firstBody.data.run?.consideredJobs).toBe(1);
    const firstRun = await storedRun(firstBody.data.run?.id ?? '');
    expect(firstRun.jobs.map((job) => job.jobId.toString())).toEqual([other._id.toString()]);
    expect(JSON.stringify(first.body)).not.toContain(rejected.title);

    await MatchRun.updateOne(
      { _id: firstRun._id },
      { $set: { status: 'COMPLETED', preferences: null, jobs: [] }, $unset: { active: 1 } },
    );

    // Changing the job text makes the old rejection no longer current.
    await Job.updateOne({ _id: rejected._id }, { $set: { description: 'A different backend job' } });
    const second = await alice.post('/api/matches/runs');
    expect(second.status).toBe(202);
    const secondBody = second.body as MatchesBody;
    expect(secondBody.data.run?.consideredJobs).toBe(2);
    const secondRun = await storedRun(secondBody.data.run?.id ?? '');
    expect(secondRun.jobs.map((job) => job.jobId.toString()).sort()).toEqual(
      [rejected._id.toString(), other._id.toString()].sort(),
    );

    await MatchRun.updateOne(
      { _id: secondRun._id },
      { $set: { status: 'COMPLETED', preferences: null, jobs: [] }, $unset: { active: 1 } },
    );
    // Changing the preferences makes a rejection stored for the old preferences no longer current.
    const savedPrefs = await alice
      .post('/api/job-preferences')
      .send({ roles: ['Backend developer'], skills: ['Node.js', 'React'] });
    expect(savedPrefs.status).toBe(200);
    const third = await alice.post('/api/matches/runs');
    expect(third.status).toBe(202);
    expect((third.body as MatchesBody).data.run?.consideredJobs).toBe(2);
  });

  it('times out a run still QUEUED after 30 minutes, and its late start does nothing', async () => {
    const clock = new Date('2026-12-21T10:00:00.000Z');
    const timed = await harness({ now: () => clock });
    const { userId } = await seedPreferences(ALICE.email);
    await seedKey(ALICE.email);
    const job = await createJob(userId);
    const oldRun = await seedRun(userId, {
      status: 'QUEUED',
      active: true,
      createdAt: new Date(clock.getTime() - 31 * 60 * 1000),
      jobs: [copyOfJob(job)],
      consideredJobs: 1,
      totalJobs: 0,
    });

    const res = await timed.alice.get('/api/matches');

    expect((res.body as MatchesBody).data.run).toMatchObject({
      id: oldRun._id.toString(),
      status: 'FAILED',
      error: { code: 'TIMEOUT' },
    });
    const stored = await storedRun(oldRun._id.toString());
    expect(stored.status).toBe('FAILED');
    expect(stored.errorCode).toBe('TIMEOUT');
    expect(stored.active).toBeUndefined();
    expect(stored.preferences).toBeNull();
    expect(stored.jobs).toEqual([]);

    // A late worker start finds the run ended and does nothing.
    const { processMatchRun } = await import('./matching.processor.js');
    const requests: string[] = [];
    await processMatchRun(oldRun._id.toString(), {
      models: ['fake'],
      readKey: () => Promise.resolve({ apiKey: 'fake-key', markRejected: () => Promise.resolve() }),
      createTransport: () => ({
        generate: (request) => {
          requests.push(request.prompt);
          return Promise.resolve('{}');
        },
      }),
    });
    expect(requests).toEqual([]);
    expect((await storedRun(oldRun._id.toString())).status).toBe('FAILED');
  });

  it('does not time out a run waiting in the queue for less than 30 minutes', async () => {
    const clock = new Date('2026-12-21T10:00:00.000Z');
    const timed = await harness({ now: () => clock });
    const { userId } = await seedPreferences(ALICE.email);
    await seedRun(userId, {
      status: 'QUEUED',
      active: true,
      createdAt: new Date(clock.getTime() - 29 * 60 * 1000),
    });

    const res = await timed.alice.get('/api/matches');

    expect((res.body as MatchesBody).data.run).toMatchObject({
      status: 'QUEUED',
      error: null,
    });
    const stored = await MatchRun.findOne({ userId }).lean();
    expect(stored?.status).toBe('QUEUED');
    expect(stored?.active).toBe(true);
  });

  it('does not time out a processing run that is still making progress', async () => {
    const clock = new Date('2026-12-21T10:00:00.000Z');
    const timed = await harness({ now: () => clock });
    const { userId } = await seedPreferences(ALICE.email);
    const run = await seedRun(userId, {
      status: 'PROCESSING',
      active: true,
      createdAt: new Date(clock.getTime() - 60 * 60 * 1000),
      scoredJobs: 5,
      totalJobs: 20,
    });
    await MatchRun.collection.updateOne(
      { _id: run._id },
      { $set: { createdAt: new Date(clock.getTime() - 60 * 60 * 1000), updatedAt: new Date(clock.getTime() - 60 * 1000) } },
    );

    const res = await timed.alice.get('/api/matches');

    expect((res.body as MatchesBody).data.run).toMatchObject({
      status: 'PROCESSING',
      error: null,
    });
  });
});
