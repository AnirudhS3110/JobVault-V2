import { readFileSync } from 'node:fs';
import { Types } from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from '../../test/database.js';
import { createSecretBox } from '../../utils/secret-box.js';
import type { GeminiRequest, GeminiTransport } from '../ai/gemini.types.js';
import { GeminiApiError } from '../ai/gemini.types.js';
import { createUserKeyReader } from '../ai-keys/user-key.reader.js';
import { AiKey } from '../ai-keys/ai-key.model.js';
import { deleteJobPreferences, saveJobPreferences } from '../job-preferences/job-preferences.service.js';
import { JobPreferences } from '../job-preferences/job-preferences.model.js';
import { JobMatch } from './job-match.model.js';
import { MatchRun, type MatchRunDocument, type MatchRunStatus } from './match-run.model.js';
import {
  jobContentHash,
  preferencesContentHash,
  toJobContent,
  type JobContent,
  type PreferencesContent,
} from './matching.content.js';
import {
  processMatchRun,
  type MatchingLogEvent,
  type MatchingProcessorDeps,
} from './matching.processor.js';

const SECRET = 'a1'.repeat(32);
const KEY = 'fake-gemini-key-000000001a2b';
const MODEL = 'primary-model';

const PREFERENCES: PreferencesContent = {
  roles: ['Backend developer'],
  skills: ['Node.js'],
  experienceYears: 1,
  summary: 'Built a job tracker.',
  locations: ['Remote'],
  jobTypes: ['FULL_TIME'],
};

interface PromptData {
  preferences: PreferencesContent;
  jobs: { label: string; job: JobContent }[];
}

function promptData(prompt: string): PromptData {
  const marker = 'Data:\n';
  const index = prompt.indexOf(marker);
  if (index < 0) {
    throw new Error('Prompt data missing');
  }
  return JSON.parse(prompt.slice(index + marker.length)) as PromptData;
}

function defaultRequirements(count = 3): { text: string; importance: string; result: string }[] {
  return Array.from({ length: count }, (_value, index) => ({
    text: `Requirement ${index + 1}`,
    importance: 'MUST',
    result: 'MET',
  }));
}

function answerFor(request: GeminiRequest): string {
  const data = promptData(request.prompt);
  return JSON.stringify({
    jobs: data.jobs.map(({ label }) => ({ label, requirements: defaultRequirements() })),
  });
}

type Responder = (request: GeminiRequest, call: number) => Promise<string> | string;

interface Rig {
  deps: MatchingProcessorDeps;
  requests: GeminiRequest[];
  apiKeys: string[];
  logs: (MatchingLogEvent | string)[];
}

function rig(responder: Responder, overrides: Partial<MatchingProcessorDeps> = {}): Rig {
  const requests: GeminiRequest[] = [];
  const apiKeys: string[] = [];
  const logs: (MatchingLogEvent | string)[] = [];
  let calls = 0;
  const transport: GeminiTransport = {
    generate: (request) => {
      requests.push(request);
      calls += 1;
      return Promise.resolve().then(() => responder(request, calls));
    },
  };
  const readKey = createUserKeyReader({
    encryptionSecret: SECRET,
    onEvent: (event) => logs.push(`key:${event}`),
  });
  const deps: MatchingProcessorDeps = {
    models: [MODEL],
    readKey,
    createTransport: (apiKey) => {
      apiKeys.push(apiKey);
      return transport;
    },
    log: (event) => logs.push(event),
    ...overrides,
  };
  return { deps, requests, apiKeys, logs };
}

interface SeedOptions {
  jobs?: number;
  withKey?: boolean;
  keyStatus?: 'ACTIVE' | 'REJECTED';
  status?: MatchRunStatus;
  preferences?: PreferencesContent;
  titles?: string[];
  description?: string;
}

async function setup(options: SeedOptions = {}) {
  const userId = new Types.ObjectId();
  const userIdString = userId.toString();
  const box = createSecretBox(SECRET);
  if (options.withKey !== false) {
    await AiKey.create({
      userId,
      ...box.seal(KEY, userIdString),
      lastFour: KEY.slice(-4),
      status: options.keyStatus ?? 'ACTIVE',
      savedAt: new Date(),
    });
  }
  const preferences = options.preferences ?? PREFERENCES;
  const count = options.jobs ?? 5;
  const jobContents = Array.from({ length: count }, (_value, index) => {
    const content: JobContent = {
      title: options.titles?.[index] ?? `Job ${index + 1} - Backend Engineer`,
      company: 'Acme',
      description: options.description ?? `Description ${index + 1} with Node.js`,
      location: 'Remote',
      employmentType: 'Full-time',
      experience: null,
      salary: null,
      internshipDuration: null,
      skills: ['Node.js'],
    };
    return {
      jobId: new Types.ObjectId(),
      contentHash: jobContentHash(toJobContent(content)),
      ...content,
    };
  });
  const status = options.status ?? 'QUEUED';
  const unfinished = status === 'QUEUED' || status === 'PROCESSING';
  const run = await MatchRun.create({
    userId,
    status,
    ...(unfinished && { active: true }),
    preferencesHash: preferencesContentHash(preferences),
    preferences,
    jobs: jobContents,
    totalJobs: jobContents.length,
    scoredJobs: 0,
    errorCode: null,
  });
  return {
    userId,
    userIdString,
    runId: run._id.toString(),
    jobs: jobContents,
    preferences,
    preferencesHash: preferencesContentHash(preferences),
  };
}

async function storedRun(runId: string): Promise<MatchRunDocument> {
  const run = await MatchRun.findById(runId).select('+preferences +jobs').lean<MatchRunDocument>();
  if (!run) {
    throw new Error('run missing');
  }
  return run;
}

beforeAll(async () => {
  await startTestDatabase();
  await Promise.all([MatchRun.init(), JobMatch.init(), AiKey.init(), JobPreferences.init()]);
});
afterAll(stopTestDatabase);
beforeEach(clearTestDatabase);

describe('successful scoring', () => {
  it('scores jobs in batches of 5, reports progress after each batch and removes the copies', async () => {
    const seeded = await setup({ jobs: 12 });
    const progress: number[] = [];
    const r = rig(async (request) => {
      const run = await MatchRun.findById(seeded.runId).lean();
      progress.push(run?.scoredJobs ?? -1);
      return answerFor(request);
    });

    await processMatchRun(seeded.runId, r.deps);

    expect(r.requests).toHaveLength(3);
    expect(
      r.requests.map((request) => promptData(request.prompt).jobs.map((job) => job.label)),
    ).toEqual([
      ['J1', 'J2', 'J3', 'J4', 'J5'],
      ['J1', 'J2', 'J3', 'J4', 'J5'],
      ['J1', 'J2'],
    ]);
    expect(progress).toEqual([0, 5, 10]);

    const run = await storedRun(seeded.runId);
    expect(run).toMatchObject({
      status: 'COMPLETED',
      scoredJobs: 12,
      totalJobs: 12,
      errorCode: null,
    });
    expect(run.active).toBeUndefined();
    expect(run.preferences).toBeNull();
    expect(run.jobs).toEqual([]);

    const matches = await JobMatch.find({ userId: seeded.userId }).lean();
    expect(matches).toHaveLength(12);
    for (const match of matches) {
      expect(match.score).toBe(100);
      expect(match.preferencesHash).toBe(seeded.preferencesHash);
      expect(match.contentHash).toMatch(/^[0-9a-f]{64}$/);
      expect(match.requirements).toHaveLength(3);
    }
    expect(r.apiKeys).toEqual([KEY]);
  });

  it('keeps a job missing from the answer unscored, and ignores unknown labels', async () => {
    const seeded = await setup({ jobs: 5 });
    const r = rig((request) => {
      const labels = promptData(request.prompt).jobs.map((job) => job.label);
      return JSON.stringify({
        jobs: [
          ...labels.slice(0, 4).map((label) => ({ label, requirements: defaultRequirements() })),
          { label: 'J9', requirements: defaultRequirements() },
        ],
      });
    });

    await processMatchRun(seeded.runId, r.deps);

    const run = await storedRun(seeded.runId);
    expect(run).toMatchObject({
      status: 'COMPLETED',
      totalJobs: 5,
      scoredJobs: 4,
      errorCode: 'SCORING_FAILED',
    });
    expect(await JobMatch.countDocuments({ userId: seeded.userId })).toBe(4);
    const missingJobId = seeded.jobs[4]?.jobId;
    expect(await JobMatch.countDocuments({ userId: seeded.userId, jobId: missingJobId })).toBe(0);
  });

  it('lets the first answer win for a repeated label', async () => {
    const seeded = await setup({ jobs: 1 });
    const r = rig(() =>
      JSON.stringify({
        jobs: [
          { label: 'J1', requirements: defaultRequirements() },
          {
            label: 'J1',
            requirements: [
              { text: 'later', importance: 'MUST', result: 'MISSING' },
              { text: 'later 2', importance: 'MUST', result: 'MISSING' },
              { text: 'later 3', importance: 'MUST', result: 'MISSING' },
            ],
          },
        ],
      }),
    );

    await processMatchRun(seeded.runId, r.deps);

    const match = await JobMatch.findOne({ userId: seeded.userId }).lean();
    expect(match?.score).toBe(100);
    expect(match?.requirements.map((requirement) => requirement.text)).toEqual([
      'Requirement 1',
      'Requirement 2',
      'Requirement 3',
    ]);
  });

  it('applies the experience limit, stores only the three requirement fields and the limited flag', async () => {
    const seeded = await setup({
      jobs: 1,
      preferences: { ...PREFERENCES, experienceYears: 0 },
    });
    const r = rig((request) => {
      const labels = promptData(request.prompt).jobs.map((job) => job.label);
      return JSON.stringify({
        jobs: labels.map((label) => ({
          label,
          requirements: [
            { text: 'Node.js', importance: 'MUST', result: 'MET' },
            { text: 'MongoDB', importance: 'MUST', result: 'MET' },
            {
              text: '3+ years',
              importance: 'MUST',
              result: 'MET',
              asksExperience: true,
              minimumYears: 3,
            },
          ],
        })),
      });
    });

    await processMatchRun(seeded.runId, r.deps);

    const match = await JobMatch.findOne({ userId: seeded.userId }).lean();
    expect(match).toMatchObject({ score: 59, limitedByExperience: true });
    for (const requirement of match?.requirements ?? []) {
      expect(Object.keys(requirement).sort()).toEqual(['importance', 'result', 'text']);
    }
  });

  it('cuts more than 12 requirements down to 12', async () => {
    const seeded = await setup({ jobs: 1 });
    const r = rig((request) => {
      const labels = promptData(request.prompt).jobs.map((job) => job.label);
      return JSON.stringify({
        jobs: labels.map((label) => ({
          label,
          requirements: Array.from({ length: 15 }, (_value, index) => ({
            text: `r${index + 1}`,
            importance: 'MUST',
            result: 'MET',
          })),
        })),
      });
    });

    await processMatchRun(seeded.runId, r.deps);

    const match = await JobMatch.findOne({ userId: seeded.userId }).lean();
    expect(match?.requirements).toHaveLength(12);
    expect(match?.requirements.map((requirement) => requirement.text)).toEqual(
      Array.from({ length: 12 }, (_value, index) => `r${index + 1}`),
    );
    expect(match?.score).toBe(100);
  });
});

describe('failed batches and failures', () => {
  it('continues with the next batch when one answer is invalid and ends COMPLETED incomplete when some scored', async () => {
    const seeded = await setup({ jobs: 10 });
    const r = rig((request, call) => (call === 1 ? 'MODEL-OUTPUT-MARKER not json' : answerFor(request)));

    await processMatchRun(seeded.runId, r.deps);

    expect(r.requests).toHaveLength(2);
    const run = await storedRun(seeded.runId);
    expect(run).toMatchObject({
      status: 'COMPLETED',
      totalJobs: 10,
      scoredJobs: 5,
      errorCode: 'SCORING_FAILED',
    });
    expect(await JobMatch.countDocuments({ userId: seeded.userId })).toBe(5);
  });

  it('ends FAILED SCORING_FAILED when every batch fails', async () => {
    const seeded = await setup({ jobs: 5 });
    const r = rig(() => 'not json');

    await processMatchRun(seeded.runId, r.deps);

    const run = await storedRun(seeded.runId);
    expect(run).toMatchObject({
      status: 'FAILED',
      scoredJobs: 0,
      totalJobs: 5,
      errorCode: 'SCORING_FAILED',
    });
    expect(run.active).toBeUndefined();
    expect(run.preferences).toBeNull();
    expect(run.jobs).toEqual([]);
    expect(await JobMatch.countDocuments()).toBe(0);
  });

  it('marks a refused key REJECTED, stops the remaining batches and ends AI_KEY_REJECTED', async () => {
    const seeded = await setup({ jobs: 10 });
    const r = rig(() => Promise.reject(new GeminiApiError(401, 'refused')));

    await processMatchRun(seeded.runId, r.deps);

    expect(r.requests).toHaveLength(1);
    expect((await AiKey.findOne({ userId: seeded.userId }).lean())?.status).toBe('REJECTED');
    const run = await storedRun(seeded.runId);
    expect(run).toMatchObject({ status: 'FAILED', scoredJobs: 0, errorCode: 'AI_KEY_REJECTED' });
  });

  it('stops on RATE_LIMITED and leaves the key ACTIVE', async () => {
    const seeded = await setup({ jobs: 10 });
    const r = rig(() => Promise.reject(new GeminiApiError(429, 'limited', { projectWide: true })));

    await processMatchRun(seeded.runId, r.deps);

    expect(r.requests).toHaveLength(1);
    expect((await AiKey.findOne({ userId: seeded.userId }).lean())?.status).toBe('ACTIVE');
    const run = await storedRun(seeded.runId);
    expect(run).toMatchObject({ status: 'FAILED', scoredJobs: 0, errorCode: 'RATE_LIMITED' });
  });

  it('ends AI_KEY_MISSING without asking Gemini when there is no working key', async () => {
    for (const keyStatus of ['none', 'REJECTED'] as const) {
      await clearTestDatabase();
      const seeded = await setup({
        jobs: 3,
        withKey: keyStatus !== 'none',
        keyStatus: keyStatus === 'none' ? 'ACTIVE' : 'REJECTED',
      });
      const r = rig(answerFor);

      await processMatchRun(seeded.runId, r.deps);

      expect(r.requests).toEqual([]);
      expect(await storedRun(seeded.runId)).toMatchObject({
        status: 'FAILED',
        errorCode: 'AI_KEY_MISSING',
        scoredJobs: 0,
      });
    }
  });
});

describe('retries and crashes', () => {
  it('skips jobs already scored on a retry after a crash, even when BullMQ still calls it attempt 1', async () => {
    const seeded = await setup({ jobs: 10 });
    let crash = false;
    let call = 0;
    const firstRequests: GeminiRequest[] = [];
    const firstTransport: GeminiTransport = {
      generate: (request) => {
        firstRequests.push(request);
        call += 1;
        if (call === 2) {
          crash = true;
        }
        return Promise.resolve(answerFor(request));
      },
    };
    const firstDeps: MatchingProcessorDeps = {
      models: [MODEL],
      readKey: createUserKeyReader({ encryptionSecret: SECRET }),
      createTransport: () => firstTransport,
      now: () => {
        if (crash) {
          throw new Error('worker crashed');
        }
        return new Date();
      },
    };

    await expect(processMatchRun(seeded.runId, firstDeps, { attempt: 1, maxAttempts: 2 })).rejects.toThrow(
      'worker crashed',
    );

    const between = await storedRun(seeded.runId);
    expect(between).toMatchObject({ status: 'PROCESSING', scoredJobs: 5 });
    expect(await JobMatch.countDocuments({ userId: seeded.userId })).toBe(5);
    const firstBatchScoredAt = (await JobMatch.find({ userId: seeded.userId }).lean()).map((match) =>
      match.scoredAt.getTime(),
    );

    const retry = rig(answerFor);
    await processMatchRun(seeded.runId, retry.deps, { attempt: 1, maxAttempts: 2 });

    expect(retry.requests).toHaveLength(1);
    expect(promptData(retry.requests[0]?.prompt ?? '').jobs.map((job) => job.job.title)).toEqual([
      'Job 6 - Backend Engineer',
      'Job 7 - Backend Engineer',
      'Job 8 - Backend Engineer',
      'Job 9 - Backend Engineer',
      'Job 10 - Backend Engineer',
    ]);
    const run = await storedRun(seeded.runId);
    expect(run).toMatchObject({ status: 'COMPLETED', scoredJobs: 10, totalJobs: 10, errorCode: null });
    expect(await JobMatch.countDocuments({ userId: seeded.userId })).toBe(10);
    const allScoredAt = (await JobMatch.find({ userId: seeded.userId }).lean()).map((match) =>
      match.scoredAt.getTime(),
    );
    for (const time of firstBatchScoredAt) {
      expect(allScoredAt).toContain(time);
    }
    expect(firstBatchScoredAt).toHaveLength(5);
  });

  it('finishes a run left PROCESSING by a worker crash', async () => {
    const seeded = await setup({ jobs: 3, status: 'PROCESSING' });
    const r = rig(answerFor);

    await processMatchRun(seeded.runId, r.deps, { attempt: 1, maxAttempts: 2 });

    expect((await storedRun(seeded.runId)).status).toBe('COMPLETED');
    expect(await JobMatch.countDocuments({ userId: seeded.userId })).toBe(3);
  });

  it('ignores finished or unknown runs', async () => {
    for (const status of ['COMPLETED', 'FAILED'] as const) {
      await clearTestDatabase();
      const seeded = await setup({ jobs: 1, status });
      const r = rig(answerFor);

      await processMatchRun(seeded.runId, r.deps);

      expect(r.requests).toEqual([]);
      expect((await storedRun(seeded.runId)).status).toBe(status);
    }

    const r = rig(answerFor);
    await processMatchRun(new Types.ObjectId().toString(), r.deps);
    expect(r.requests).toEqual([]);
  });

  it('records SCORING_FAILED on the last attempt without storing the raw error', async () => {
    const seeded = await setup({ jobs: 1 });
    const r = rig(answerFor);
    r.deps.readKey = () => Promise.reject(new Error('mongodb://user:hunter2@host/db leaked'));

    await processMatchRun(seeded.runId, r.deps, { attempt: 2, maxAttempts: 2 });

    const run = await storedRun(seeded.runId);
    expect(run).toMatchObject({ status: 'FAILED', errorCode: 'SCORING_FAILED' });
    expect(JSON.stringify(run)).not.toContain('hunter2');
    expect(JSON.stringify(r.logs)).not.toContain('hunter2');
  });
});

describe('preferences changing during a run', () => {
  it('stops without writing when preferences are deleted during a batch', async () => {
    const seeded = await setup({ jobs: 5 });
    const r = rig(async (request) => {
      await deleteJobPreferences(seeded.userIdString);
      return answerFor(request);
    });

    await processMatchRun(seeded.runId, r.deps);

    expect(await JobMatch.countDocuments({ userId: seeded.userId })).toBe(0);
    const run = await storedRun(seeded.runId);
    expect(run).toMatchObject({
      status: 'FAILED',
      errorCode: 'CANCELLED',
      scoredJobs: 0,
    });
    expect(run.active).toBeUndefined();
    expect(run.preferences).toBeNull();
    expect(run.jobs).toEqual([]);
  });

  it('leaves no match when preferences are deleted at the same moment as a write', async () => {
    const seeded = await setup({ jobs: 5 });
    await JobPreferences.create({
      userId: seeded.userId,
      ...PREFERENCES,
    });
    let triggerDelete = false;
    let deletion: Promise<void> | undefined;
    const deps: MatchingProcessorDeps = {
      models: [MODEL],
      readKey: createUserKeyReader({ encryptionSecret: SECRET }),
      createTransport: () => ({
        generate: (request) => {
          triggerDelete = true;
          return Promise.resolve(answerFor(request));
        },
      }),
      now: () => {
        if (triggerDelete && !deletion) {
          deletion = deleteJobPreferences(seeded.userIdString);
        }
        return new Date();
      },
    };

    await processMatchRun(seeded.runId, deps);
    await deletion;

    expect(await JobMatch.countDocuments({ userId: seeded.userId })).toBe(0);
    const run = await storedRun(seeded.runId);
    expect(run.status).toBe('FAILED');
    expect(run.errorCode).toBe('CANCELLED');
    expect(run.preferences).toBeNull();
    expect(run.jobs).toEqual([]);
  });

  it('keeps scoring with the copied preferences when preferences are saved during a run', async () => {
    const seeded = await setup({ jobs: 5 });
    await JobPreferences.create({
      userId: seeded.userId,
      ...PREFERENCES,
    });
    let savedNew = false;
    const newPreferences: PreferencesContent = {
      roles: ['Data scientist'],
      skills: ['Python'],
      experienceYears: 2,
      summary: 'New preferences',
      locations: [],
      jobTypes: [],
    };
    const r = rig(async (request) => {
      if (!savedNew) {
        savedNew = true;
        await saveJobPreferences(seeded.userIdString, newPreferences);
      }
      return answerFor(request);
    });

    await processMatchRun(seeded.runId, r.deps);

    // The prompt was built from the run's copy; scoring continued.
    expect(promptData(r.requests[0]?.prompt ?? '').preferences).toEqual(PREFERENCES);
    expect(await JobPreferences.findOne({ userId: seeded.userId }).lean()).toMatchObject({
      roles: ['Data scientist'],
      skills: ['Python'],
    });
    const run = await storedRun(seeded.runId);
    expect(run).toMatchObject({ status: 'COMPLETED', scoredJobs: 5, errorCode: null });
    const matches = await JobMatch.find({ userId: seeded.userId }).lean();
    expect(matches).toHaveLength(5);
    for (const match of matches) {
      expect(match.preferencesHash).toBe(seeded.preferencesHash);
    }
  });
});

describe('older matches', () => {
  async function seedOldMatch(userId: Types.ObjectId) {
    const old = await JobMatch.create({
      userId,
      jobId: new Types.ObjectId(),
      preferencesHash: 'old-preference-hash',
      contentHash: 'old-content-hash',
      score: 50,
      requirements: [],
      scoredAt: new Date('2026-12-01T00:00:00Z'),
    });
    return old._id.toString();
  }

  it('keeps matches for older preferences after an incomplete run', async () => {
    const seeded = await setup({ jobs: 5 });
    const oldId = await seedOldMatch(seeded.userId);
    const r = rig((request) => {
      const labels = promptData(request.prompt).jobs.map((job) => job.label);
      return JSON.stringify({
        jobs: labels.slice(0, 4).map((label) => ({ label, requirements: defaultRequirements() })),
      });
    });

    await processMatchRun(seeded.runId, r.deps);

    expect((await storedRun(seeded.runId)).status).toBe('COMPLETED');
    expect(await JobMatch.countDocuments({ _id: oldId })).toBe(1);
  });

  it('deletes matches for older preferences after a complete run', async () => {
    const seeded = await setup({ jobs: 5 });
    const oldId = await seedOldMatch(seeded.userId);
    const r = rig(answerFor);

    await processMatchRun(seeded.runId, r.deps);

    expect((await storedRun(seeded.runId)).status).toBe('COMPLETED');
    expect(await JobMatch.countDocuments({ _id: oldId })).toBe(0);
    expect(await JobMatch.countDocuments({ userId: seeded.userId })).toBe(5);
  });
});

describe('timed-out runs and logging', () => {
  it('writes nothing for a run that timed out before the worker result arrives', async () => {
    const seeded = await setup({ jobs: 5, status: 'PROCESSING' });
    // The API ends a stale run as FAILED TIMEOUT and removes the copies.
    await MatchRun.updateOne(
      { _id: seeded.runId },
      {
        $set: { status: 'FAILED', errorCode: 'TIMEOUT', preferences: null, jobs: [] },
        $unset: { active: 1 },
      },
    );
    const r = rig(answerFor);

    await processMatchRun(seeded.runId, r.deps);

    expect(r.requests).toEqual([]);
    expect(await JobMatch.countDocuments()).toBe(0);
    expect(await storedRun(seeded.runId)).toMatchObject({
      status: 'FAILED',
      errorCode: 'TIMEOUT',
      scoredJobs: 0,
    });
  });

  it('never logs job text, preferences, the key or model output', async () => {
    const seeded = await setup({
      jobs: 2,
      titles: ['JOB-TITLE-MARKER Backend Engineer', 'JOB-TITLE-MARKER 2'],
      description: 'JOB-DESCRIPTION-MARKER with Node.js',
      preferences: { ...PREFERENCES, summary: 'PREF-SUMMARY-MARKER' },
    });
    const r = rig((request) =>
      JSON.stringify({
        jobs: promptData(request.prompt).jobs.map(({ label }) => ({
          label,
          requirements: [
            { text: 'MODEL-OUTPUT-MARKER', importance: 'MUST', result: 'MET' },
            { text: 'second', importance: 'MUST', result: 'MET' },
            { text: 'third', importance: 'NICE', result: 'MISSING' },
          ],
        })),
      }),
    );

    await processMatchRun(seeded.runId, r.deps);

    const captured = JSON.stringify(r.logs);
    expect(captured).not.toContain('JOB-TITLE-MARKER');
    expect(captured).not.toContain('JOB-DESCRIPTION-MARKER');
    expect(captured).not.toContain('PREF-SUMMARY-MARKER');
    expect(captured).not.toContain('MODEL-OUTPUT-MARKER');
    expect(captured).not.toContain(KEY);
    expect(captured).not.toContain('Node.js');
    for (const log of r.logs) {
      if (typeof log === 'string') {
        continue;
      }
      expect(Object.keys(log).sort()).toEqual(['outcome', 'runId']);
    }
  });

  it('does not import Jobs or Applications in worker-side matching files', () => {
    const files = [
      'matching.processor.ts',
      'matching.prompt.ts',
      'matching.score.ts',
      'matching.content.ts',
      'match-run.model.ts',
      'job-match.model.ts',
    ];
    for (const file of files) {
      const source = readFileSync(new URL(file, import.meta.url), 'utf8');
      const imports = source.split('\n').filter((line) => /^\s*(import|export)\b.*from\s/.test(line));
      expect(
        imports.filter((line) => /modules\/(jobs|applications)|\.\.\/(jobs|applications)\//.test(line)),
        file,
      ).toEqual([]);
    }
  });
});
