import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { Queue } from 'bullmq';
import { afterAll, describe, expect, it } from 'vitest';
import { isReachable } from '../../test/service-available.js';
import { createRedisClient, parseRedisUrl } from '../extraction/redis-connection.js';
import { createResumeProducer } from './resume.queue.js';

// Real Redis (docker compose up -d redis). Skipped, with the reason shown, when unreachable.
const redisUrl = process.env.REDIS_URL ?? 'redis://localhost:6379';
const redis = parseRedisUrl(redisUrl);
const available = await isReachable(redis.host, redis.port);

describe.skipIf(!available)('resume producer against real Redis', () => {
  // Its own queue, so a worker that is running does not take the test's jobs.
  const queueName = `resume-test-${randomUUID()}`;
  const producer = createResumeProducer(redisUrl, queueName);
  const inspectorConnection = createRedisClient(redisUrl, { maxRetriesPerRequest: null });
  const inspector = new Queue(queueName, { connection: inspectorConnection });
  const readId = randomUUID();

  afterAll(async () => {
    await inspector.obliterate({ force: true });
    await inspector.close();
    inspectorConnection.disconnect();
    await producer.close();
  });

  it('queues a job whose payload is only the read id, with the read id as job id', async () => {
    await producer.enqueue(readId);

    const job = await inspector.getJob(readId);
    expect(job?.id).toBe(readId);
    expect(job?.data).toEqual({ readId });
    expect(job?.opts.attempts).toBe(2);
  });

  it('does not queue the same read twice', async () => {
    await producer.enqueue(readId);
    await producer.enqueue(readId);

    const waiting = await inspector.getJobs(['waiting', 'delayed', 'active']);
    expect(waiting.filter((job) => job.id === readId)).toHaveLength(1);
  });
});

describe.skipIf(available)('resume producer against real Redis (skipped)', () => {
  it.skip(`Redis is not reachable at ${redis.host}:${redis.port}; run "docker compose up -d redis"`, () => undefined);
});
