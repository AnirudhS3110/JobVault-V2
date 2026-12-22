import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { Queue } from 'bullmq';
import { Types } from 'mongoose';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createSecretBox } from '../utils/secret-box.js';
import { createUserKeyReader } from '../modules/ai-keys/user-key.reader.js';
import { AiKey } from '../modules/ai-keys/ai-key.model.js';
import { createEmbedder } from '../modules/embeddings/embedder.js';
import {
  DEFAULT_EMBEDDING_MODEL_DIR,
  EMBEDDING_MODEL_FILES,
  EMBEDDING_MODEL_ID,
} from '../modules/embeddings/embedding.config.js';
import { createEmbeddingProducer } from '../modules/embeddings/embedding.queue.js';
import { createEmbeddingsService } from '../modules/embeddings/embeddings.service.js';
import { configureSearchIndex } from '../modules/embeddings/search-index.js';
import { SearchVector } from '../modules/embeddings/search-vector.model.js';
import { createRedisClient, parseRedisUrl } from '../modules/extraction/redis-connection.js';
import { createJob } from '../modules/jobs/jobs.service.js';
import type { CreateJobInput } from '../modules/jobs/jobs.validation.js';
import { Job } from '../modules/jobs/job.model.js';
import { JobPreferences } from '../modules/job-preferences/job-preferences.model.js';
import { saveJobPreferences } from '../modules/job-preferences/job-preferences.service.js';
import { JobMatch } from '../modules/matching/job-match.model.js';
import { MatchRun } from '../modules/matching/match-run.model.js';
import { createMatchingProducer } from '../modules/matching/matching.queue.js';
import { createMatchingService } from '../modules/matching/matching.service.js';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from '../test/database.js';
import { isReachable } from '../test/service-available.js';
import { startEmbeddingWorker } from './embedding.runtime.js';
import { startMatchingWorker } from './matching.runtime.js';

// Real Redis, the real embedding model and the real queues, with Gemini faked.
// Skipped, with the reason shown, when Redis or the model files are missing.
const redisUrl = process.env.REDIS_URL ?? 'redis://localhost:6379';
const redis = parseRedisUrl(redisUrl);
const redisAvailable = await isReachable(redis.host, redis.port);
const modelDir = path.resolve(process.env.EMBEDDING_MODEL_DIR || DEFAULT_EMBEDDING_MODEL_DIR);
const modelAvailable = EMBEDDING_MODEL_FILES.every((file) =>
  existsSync(path.join(modelDir, EMBEDDING_MODEL_ID, file)),
);
const skipReason = !redisAvailable
  ? `Redis is not reachable at ${redis.host}:${redis.port}; run "docker compose up -d redis"`
  : !modelAvailable
    ? `Embedding model files not found in ${modelDir}; run "npm run model:download"`
    : null;

const SECRET = 'c1'.repeat(32);
const KEY = 'fake-gemini-key-000000009z9y';

const preferences = {
  roles: ['Backend developer'],
  skills: ['Node.js', 'MongoDB'],
  experienceYears: 1,
  summary: 'Build backend APIs and services with Node.js and MongoDB.',
  locations: ['Remote'],
  jobTypes: ['FULL_TIME' as const],
};

function jobInput(overrides: Partial<CreateJobInput>): CreateJobInput {
  return {
    title: 'Server-side engineer',
    company: 'Acme',
    description: 'Build REST microservices with Express and Postgres.',
    sourceUrl: 'https://example.com/job',
    applicationUrl: null,
    location: 'Remote',
    employmentType: 'Full-time',
    experience: null,
    salary: null,
    internshipDuration: null,
    skills: ['Kubernetes', 'Express'],
    closingDate: null,
    department: null,
    visibility: 'PUBLIC',
    communityIds: [],
    contactEmails: [],
    contactPhones: [],
    ...overrides,
  };
}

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

describe.skipIf(skipReason !== null)(
  `semantic ranking through the real queues and model${skipReason ? ` (skipped: ${skipReason})` : ''}`,
  () => {
  const embeddingQueueName = `ranking-embedding-test-${randomUUID()}`;
  const matchingQueueName = `ranking-matching-test-${randomUUID()}`;
  let embeddingProducer: ReturnType<typeof createEmbeddingProducer>;
  let matchingProducer: ReturnType<typeof createMatchingProducer>;
  let embeddingWorker: ReturnType<typeof startEmbeddingWorker>;
  let matchingWorker: ReturnType<typeof startMatchingWorker>;
  let releaseWorker: (() => void) | undefined;

  beforeAll(async () => {
    await startTestDatabase();
    await Promise.all([
      Job.init(),
      JobPreferences.init(),
      SearchVector.init(),
      MatchRun.init(),
      JobMatch.init(),
      AiKey.init(),
    ]);
    const embedder = createEmbedder({ modelDir, allowDownload: false });
    embeddingProducer = createEmbeddingProducer(redisUrl, embeddingQueueName);
    matchingProducer = createMatchingProducer(redisUrl, matchingQueueName);
    configureSearchIndex(createEmbeddingsService({ queue: embeddingProducer }));
    embeddingWorker = startEmbeddingWorker({
      redisUrl,
      queueName: embeddingQueueName,
      deps: { embedder },
    });
  });

  afterAll(async () => {
    configureSearchIndex(null);
    releaseWorker?.();
    await matchingWorker?.close();
    await embeddingWorker?.close();
    await matchingProducer?.close();
    await embeddingProducer?.close();
    const connection = createRedisClient(redisUrl, { maxRetriesPerRequest: null });
    for (const queueName of [embeddingQueueName, matchingQueueName]) {
      const queue = new Queue(queueName, { connection });
      await queue.obliterate({ force: true });
      await queue.close();
    }
    connection.disconnect();
    await stopTestDatabase();
  });

  it('saves jobs and preferences, builds vectors, starts a run and includes the job in other words', async () => {
    await clearTestDatabase();
    const userId = new Types.ObjectId().toString();
    const box = createSecretBox(SECRET);
    await AiKey.create({
      userId,
      ...box.seal(KEY, userId),
      lastFour: KEY.slice(-4),
      status: 'ACTIVE',
      savedAt: new Date(),
    });

    const semantic = await createJob(
      userId,
      jobInput({ title: 'Server-side engineer' }),
    );
    await saveJobPreferences(userId, preferences);

    await vi.waitFor(
      async () => {
        const semanticVector = await SearchVector.findOne({
          kind: 'JOB',
          ownerId: semantic.id,
        }).lean();
        const preferencesVector = await SearchVector.findOne({
          kind: 'PREFERENCES',
          ownerId: userId,
        }).lean();
        expect(semanticVector?.vector).not.toBeNull();
        expect(preferencesVector?.vector).not.toBeNull();
      },
      { timeout: 45_000 },
    );

    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    releaseWorker = release;
    matchingWorker = startMatchingWorker({
      redisUrl,
      queueName: matchingQueueName,
      deps: {
        models: ['fake-model'],
        readKey: createUserKeyReader({ encryptionSecret: SECRET }),
        createTransport: () => ({
          generate: async (request) => {
            await gate;
            const labels = labelsFromPrompt(request.prompt);
            if (isQuickPrompt(request.prompt)) {
              return JSON.stringify({ jobs: labels.map((label) => ({ label, rating: 3 })) });
            }
            return JSON.stringify({
              jobs: labels.map((label) => ({
                label,
                requirements: [
                  { text: 'Node.js', importance: 'MUST', result: 'MET' },
                  { text: 'MongoDB', importance: 'MUST', result: 'MET' },
                  { text: 'Docker', importance: 'NICE', result: 'MISSING' },
                ],
              })),
            });
          },
        }),
      },
    });

    const matching = createMatchingService({
      encryptionSecret: SECRET,
      queue: matchingProducer,
      now: () => new Date(),
    });
    const started = await matching.startRun(userId);
    expect(started.statusCode).toBe(202);
    const runId = started.data.run?.id ?? '';
    const stored = await MatchRun.findById(runId).select('+preferences +jobs').lean();
    expect(stored?.jobs.map((job) => job.jobId.toString())).toContain(semantic.id);

    release();
    await vi.waitFor(
      async () => {
        const match = await JobMatch.findOne({ userId, jobId: semantic.id }).lean();
        expect(match).not.toBeNull();
      },
      { timeout: 30_000 },
    );
    const finished = await MatchRun.findById(runId).lean();
    expect(finished?.status).toBe('COMPLETED');
    expect(finished?.quickReadDone).toBe(true);
    expect(finished?.scoredJobs).toBe(finished?.totalJobs);
  });
  },
);
