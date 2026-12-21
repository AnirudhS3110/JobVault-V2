import 'dotenv/config';
import { existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { Queue } from 'bullmq';
import { Types } from 'mongoose';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createEmbedder } from '../modules/embeddings/embedder.js';
import {
  DEFAULT_EMBEDDING_MODEL_DIR,
  EMBEDDING_DIMENSIONS,
  EMBEDDING_MODEL_FILES,
  EMBEDDING_MODEL_ID,
} from '../modules/embeddings/embedding.config.js';
import { createEmbeddingsService, similarity } from '../modules/embeddings/embeddings.service.js';
import { createEmbeddingProducer } from '../modules/embeddings/embedding.queue.js';
import { decodeVector, SearchVector } from '../modules/embeddings/search-vector.model.js';
import { createRedisClient, parseRedisUrl } from '../modules/extraction/redis-connection.js';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from '../test/database.js';
import { isReachable } from '../test/service-available.js';
import { startEmbeddingWorker } from './embedding.runtime.js';

// Real Redis, the real queue worker and the real model. Skipped, with the reason shown, when either
// service or the model files are missing.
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

describe.skipIf(skipReason !== null)('embeddings through the real queue, worker and model', () => {
  const queueName = `embedding-test-${randomUUID()}`;
  let embedder: ReturnType<typeof createEmbedder>;

  beforeAll(async () => {
    await startTestDatabase();
    await SearchVector.init();
    embedder = createEmbedder({ modelDir, allowDownload: false });
  });

  afterAll(async () => {
    const connection = createRedisClient(redisUrl, { maxRetriesPerRequest: null });
    const queue = new Queue(queueName, { connection });
    await queue.obliterate({ force: true });
    await queue.close();
    connection.disconnect();
    await stopTestDatabase();
  });

  it('embeds one text through the queue, the worker and the model', async () => {
    await clearTestDatabase();
    const service = createEmbeddingsService({ queue: null });
    const text = 'Backend developer. Skills: Node.js, MongoDB';
    const contentHash = service.hashText(text);
    const row = await SearchVector.create({
      kind: 'JOB',
      ownerId: new Types.ObjectId(),
      contentHash,
      text,
      vector: null,
    });
    const producer = createEmbeddingProducer(redisUrl, queueName);
    const worker = startEmbeddingWorker({ redisUrl, queueName, deps: { embedder } });

    try {
      await producer.enqueueMany([{ vectorId: row._id.toString(), contentHash }]);
      await vi.waitFor(
        async () => {
          const stored = await SearchVector.findById(row._id).lean();
          expect(stored?.vector).not.toBeNull();
        },
        { timeout: 30_000 },
      );
    } finally {
      await worker.close();
      await producer.close();
    }

    const stored = await SearchVector.findById(row._id).lean();
    const vector = decodeVector(stored?.vector);
    expect(vector).not.toBeNull();
    expect(vector).toHaveLength(EMBEDDING_DIMENSIONS);
    expect(stored?.text).toBeNull();
    expect(similarity(vector ?? new Float32Array(), vector ?? new Float32Array())).toBeCloseTo(1, 4);
  });

  it('ranks a backend sentence closer to a backend role than to an HR role', async () => {
    const backend = await embedder.embed('JOB', 'Backend developer. Skills: Node.js, MongoDB');
    const serverSide = await embedder.embed('JOB', 'Server-side engineer building REST services in Express');
    const hr = await embedder.embed('JOB', 'HR executive, recruitment and payroll');

    const close = similarity(backend, serverSide);
    const far = similarity(backend, hr);
    expect(close).toBeGreaterThan(far);
  });
});

describe.skipIf(skipReason === null)('embeddings end to end (skipped)', () => {
  it.skip(skipReason ?? 'Services unavailable', () => undefined);
});
