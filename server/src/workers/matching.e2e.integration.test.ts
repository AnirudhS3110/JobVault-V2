import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { Queue } from 'bullmq';
import { Types } from 'mongoose';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createRedisClient, parseRedisUrl } from '../modules/extraction/redis-connection.js';
import { JobMatch } from '../modules/matching/job-match.model.js';
import { MatchRun, type MatchRunDocument } from '../modules/matching/match-run.model.js';
import {
  jobContentHash,
  preferencesContentHash,
  type JobContent,
  type PreferencesContent,
} from '../modules/matching/matching.content.js';
import { createMatchingProducer } from '../modules/matching/matching.queue.js';
import { startTestDatabase, stopTestDatabase } from '../test/database.js';
import { isReachable } from '../test/service-available.js';
import { startMatchingWorker } from './matching.runtime.js';

// Real Redis and the real queue consumer; Gemini and the user's key are faked.
const redisUrl = process.env.REDIS_URL ?? 'redis://localhost:6379';
const redis = parseRedisUrl(redisUrl);
const available = await isReachable(redis.host, redis.port);

const preferences: PreferencesContent = {
  roles: ['Backend developer'],
  skills: ['Node.js'],
  experienceYears: 1,
  summary: 'Built a job tracker.',
  locations: ['Remote'],
  jobTypes: ['FULL_TIME'],
};

const jobContent: JobContent = {
  title: 'Backend Engineer',
  company: 'Acme',
  description: 'Build APIs with Node.js.',
  location: 'Remote',
  employmentType: 'Full-time',
  experience: null,
  salary: null,
  internshipDuration: null,
  skills: ['Node.js'],
};

function promptJobs(prompt: string): Record<string, unknown>[] {
  const marker = 'Data:\n';
  const index = prompt.indexOf(marker);
  const data = JSON.parse(prompt.slice(index + marker.length)) as {
    jobs: Record<string, unknown>[];
  };
  return data.jobs;
}

function isQuickPrompt(prompt: string): boolean {
  const first = promptJobs(prompt)[0];
  return first !== undefined && !('job' in first);
}

function labelsFromPrompt(prompt: string): string[] {
  return promptJobs(prompt).map((job) => String(job.label));
}

describe.skipIf(!available)('a matching run through the real queue', () => {
  const queueName = `matching-test-${randomUUID()}`;

  beforeAll(startTestDatabase);
  afterAll(async () => {
    const connection = createRedisClient(redisUrl, { maxRetriesPerRequest: null });
    const queue = new Queue(queueName, { connection });
    await queue.obliterate({ force: true });
    await queue.close();
    connection.disconnect();
    await stopTestDatabase();
  });

  it('is scored, stored and its copies removed', async () => {
    const userId = new Types.ObjectId();
    const jobId = new Types.ObjectId();
    const run = await MatchRun.create({
      userId,
      status: 'QUEUED',
      active: true,
      preferencesHash: preferencesContentHash(preferences),
      preferences,
      jobs: [
        {
          jobId,
          contentHash: jobContentHash(jobContent),
          ...jobContent,
        },
      ],
      consideredJobs: 1,
      quickReadDone: false,
      totalJobs: 0,
      scoredJobs: 0,
      errorCode: null,
    });
    const runId = run._id.toString();
    const producer = createMatchingProducer(redisUrl, queueName);
    const worker = startMatchingWorker({
      redisUrl,
      queueName,
      deps: {
        models: ['fake-model'],
        readKey: () => Promise.resolve({ apiKey: 'fake-key', markRejected: () => Promise.resolve() }),
        createTransport: () => ({
          generate: (request) => {
            const labels = labelsFromPrompt(request.prompt);
            if (isQuickPrompt(request.prompt)) {
              return Promise.resolve(
                JSON.stringify({ jobs: labels.map((label) => ({ label, rating: 3 })) }),
              );
            }
            return Promise.resolve(
              JSON.stringify({
                jobs: labels.map((label) => ({
                  label,
                  requirements: [
                    { text: 'Node.js', importance: 'MUST', result: 'MET' },
                    { text: 'MongoDB', importance: 'MUST', result: 'MET' },
                    { text: 'Docker', importance: 'NICE', result: 'MISSING' },
                  ],
                })),
              }),
            );
          },
        }),
      },
    });

    try {
      await producer.enqueue(runId);
      await vi.waitFor(
        async () => expect((await MatchRun.findById(runId).lean())?.status).toBe('COMPLETED'),
        { timeout: 15_000 },
      );
    } finally {
      await worker.close();
      await producer.close();
    }

    const stored = await MatchRun.findById(runId)
      .select('+preferences +jobs')
      .lean<MatchRunDocument>();
    expect(stored).toMatchObject({
      status: 'COMPLETED',
      consideredJobs: 1,
      scoredJobs: 1,
      totalJobs: 1,
      errorCode: null,
      quickReadDone: true,
    });
    expect(stored?.active).toBeUndefined();
    expect(stored?.preferences).toBeNull();
    expect(stored?.jobs).toEqual([]);

    const match = await JobMatch.findOne({ userId, jobId }).lean();
    expect(match).toMatchObject({
      score: 80,
      preferencesHash: preferencesContentHash(preferences),
      contentHash: jobContentHash(jobContent),
    });
    expect(match?.requirements).toHaveLength(3);
  });
});
