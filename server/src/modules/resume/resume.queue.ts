import { Queue, type JobsOptions } from 'bullmq';
import type { ResumeQueue } from './resume.service.js';
import { createRedisClient } from '../extraction/redis-connection.js';

export const RESUME_QUEUE_NAME = 'resume';

/** How long the API waits for Redis before telling the user resume reading is unavailable. */
const ENQUEUE_TIMEOUT_MS = 3000;

/**
 * A read is retried only for unexpected faults (for example the database being down); the worker
 * marks deterministic failures without throwing. The job id is the read id, so a read can never be
 * queued twice.
 */
export const RESUME_JOB_OPTIONS: JobsOptions = {
  attempts: 2,
  backoff: { type: 'exponential', delay: 5000 },
  removeOnComplete: { age: 60 * 60, count: 1000 },
  removeOnFail: { age: 24 * 60 * 60, count: 1000 },
};

export interface ResumeProducer extends ResumeQueue {
  close(): Promise<void>;
}

/**
 * The API's end of the resume queue. The payload is the read id and nothing else: no file, no
 * user, no key. `enableOfflineQueue: false` makes a call fail at once when Redis is down.
 */
export function createResumeProducer(redisUrl: string, queueName: string = RESUME_QUEUE_NAME): ResumeProducer {
  const connection = createRedisClient(redisUrl, { enableOfflineQueue: false, maxRetriesPerRequest: 1 });
  const queue = new Queue<{ readId: string }>(queueName, {
    connection,
    defaultJobOptions: RESUME_JOB_OPTIONS,
  });
  queue.on('error', () => undefined);

  return {
    async enqueue(readId: string): Promise<void> {
      let timer: NodeJS.Timeout | undefined;
      const timeout = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('Queue timed out')), ENQUEUE_TIMEOUT_MS);
      });
      try {
        await Promise.race([queue.add('read', { readId }, { jobId: readId }), timeout]);
      } finally {
        clearTimeout(timer);
      }
    },
    async close(): Promise<void> {
      try {
        await queue.close();
      } catch {
        // Only called while shutting down. BullMQ throws if closing a queue that never managed to
        // connect (Redis was down), and there is nothing left to release in that case.
      }
      connection.disconnect();
    },
  };
}
