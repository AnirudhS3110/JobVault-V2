import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { Queue } from 'bullmq';
import { afterAll, describe, expect, it } from 'vitest';
import { isReachable } from '../../test/service-available.js';
import { createRedisClient, parseRedisUrl } from '../extraction/redis-connection.js';
import { createEmbeddingProducer, embeddingJobId } from './embedding.queue.js';

// Real Redis (docker compose up -d redis). Skipped, with the reason shown, when unreachable.
const redisUrl = process.env.REDIS_URL ?? 'redis://localhost:6379';
const redis = parseRedisUrl(redisUrl);
const available = await isReachable(redis.host, redis.port);

describe.skipIf(!available)('embedding producer against real Redis', () => {
  const queueName = `embedding-test-${randomUUID()}`;
  const producer = createEmbeddingProducer(redisUrl, queueName);
  const inspectorConnection = createRedisClient(redisUrl, { maxRetriesPerRequest: null });
  const inspector = new Queue(queueName, { connection: inspectorConnection });
  const vectorId = '665f1c2e9b1e8a0012340001';
  const contentHash = 'c'.repeat(64);

  afterAll(async () => {
    await inspector.obliterate({ force: true });
    await inspector.close();
    inspectorConnection.disconnect();
    await producer.close();
  });

  it('queues a job with both values, the combined job id and the retry/removal options', async () => {
    await producer.enqueueMany([{ vectorId, contentHash }]);

    const job = await inspector.getJob(embeddingJobId(vectorId, contentHash));
    expect(job?.id).toBe(embeddingJobId(vectorId, contentHash));
    expect(job?.id).not.toContain(':');
    expect(job?.data).toEqual({ vectorId, contentHash });
    expect(job?.opts.attempts).toBe(3);
    expect(job?.opts.backoff).toEqual({ type: 'exponential', delay: 5000 });
    expect(job?.opts.removeOnComplete).toBe(true);
    expect(job?.opts.removeOnFail).toBe(true);
  });

  it('adds many jobs at once', async () => {
    const secondVectorId = '665f1c2e9b1e8a0012340002';
    const secondHash = 'd'.repeat(64);
    await producer.enqueueMany([
      { vectorId: secondVectorId, contentHash: secondHash },
      { vectorId: '665f1c2e9b1e8a0012340003', contentHash: 'e'.repeat(64) },
    ]);

    const waiting = await inspector.getJobs(['waiting', 'delayed', 'active']);
    expect(waiting.some((job) => job.id === embeddingJobId(secondVectorId, secondHash))).toBe(true);
    expect(waiting.some((job) => job.id === embeddingJobId('665f1c2e9b1e8a0012340003', 'e'.repeat(64)))).toBe(true);
  });
});

describe.skipIf(available)('embedding producer against real Redis (skipped)', () => {
  it.skip(`Redis is not reachable at ${redis.host}:${redis.port}; run "docker compose up -d redis"`, () => undefined);
});
