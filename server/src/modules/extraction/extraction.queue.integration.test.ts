import 'dotenv/config';
import { Queue, Worker } from 'bullmq';
import { Types } from 'mongoose';
import { afterAll, describe, expect, it } from 'vitest';
import { isReachable } from '../../test/service-available.js';
import { createExtractionProducer, EXTRACTION_QUEUE_NAME } from './extraction.queue.js';
import { createRedisClient, parseRedisUrl } from './redis-connection.js';

// Real Redis (docker compose up -d redis). Skipped, with the reason shown, when unreachable.
const redisUrl = process.env.REDIS_URL ?? 'redis://localhost:6379';
const redis = parseRedisUrl(redisUrl);
const available = await isReachable(redis.host, redis.port);

describe.skipIf(!available)('extraction producer against real Redis', () => {
  const producer = createExtractionProducer(redisUrl);
  const inspectorConnection = createRedisClient(redisUrl, { maxRetriesPerRequest: null });
  const inspector = new Queue(EXTRACTION_QUEUE_NAME, { connection: inspectorConnection });
  const taskId = new Types.ObjectId().toString();
  const backgroundId = new Types.ObjectId().toString();
  const retriedId = new Types.ObjectId().toString();

  afterAll(async () => {
    for (const id of [taskId, backgroundId, retriedId, `${retriedId}-123`]) {
      await (await inspector.getJob(id))?.remove();
    }
    await inspector.close();
    inspectorConnection.disconnect();
    await producer.close();
  });

  it('queues a job whose payload is only the task id, with the task id as job id', async () => {
    await producer.enqueue(taskId);

    const job = await inspector.getJob(taskId);
    expect(job?.id).toBe(taskId);
    expect(job?.data).toEqual({ taskId });
    expect(job?.opts.attempts).toBe(2);
    expect(job?.opts.priority).toBeUndefined();
  });

  it('does not queue the same task twice', async () => {
    await producer.enqueue(taskId);
    await producer.enqueue(taskId);

    const waiting = await inspector.getJobs(['waiting', 'delayed', 'active']);
    expect(waiting.filter((job) => job.id === taskId)).toHaveLength(1);
  });

  it('gives a background post the lower queue priority', async () => {
    await producer.enqueue(backgroundId, { background: true });

    const job = await inspector.getJob(backgroundId);
    expect(job?.opts.priority).toBe(10);
    expect(job?.data).toEqual({ taskId: backgroundId });
  });

  it('adds a retry as a new job after the first job finished', async () => {
    await producer.enqueue(retriedId);
    const workerConnection = createRedisClient(redisUrl, { maxRetriesPerRequest: null });
    const worker = new Worker(EXTRACTION_QUEUE_NAME, () => Promise.resolve(), { connection: workerConnection });
    try {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('job did not finish')), 10_000);
        worker.on('completed', (job) => {
          if (job.id === retriedId) {
            clearTimeout(timer);
            resolve();
          }
        });
      });
    } finally {
      await worker.close();
      workerConnection.disconnect();
    }

    await producer.enqueue(retriedId, { retry: 123 });

    const retryJob = await inspector.getJob(`${retriedId}-123`);
    expect(retryJob?.id).toBe(`${retriedId}-123`);
    expect(retryJob?.data).toEqual({ taskId: retriedId });
  });
});

describe.skipIf(available)('extraction producer against real Redis (skipped)', () => {
  it.skip(`Redis is not reachable at ${redis.host}:${redis.port}; run "docker compose up -d redis"`, () => undefined);
});
