import { Queue, type JobsOptions } from 'bullmq';
import type { MatchingQueue } from './matching.service.js';
import { createRedisClient } from '../extraction/redis-connection.js';

export const MATCHING_QUEUE_NAME = 'matching';

/** How long the API waits for Redis before telling the user matching is unavailable. */
const ENQUEUE_TIMEOUT_MS = 3000;

/** The job id is the run id, so a run can never be queued twice. Two attempts, as for extraction. */
export const MATCHING_JOB_OPTIONS: JobsOptions = {
  attempts: 2,
  backoff: { type: 'exponential', delay: 5000 },
  removeOnComplete: { age: 60 * 60, count: 1000 },
  removeOnFail: { age: 24 * 60 * 60, count: 1000 },
};

export interface MatchingProducer extends MatchingQueue {
  close(): Promise<void>;
}

/**
 * The API's end of the matching queue. The payload is the run id and nothing else: no job text,
 * no preferences, no user, no key. `enableOfflineQueue: false` makes a call fail at once when
 * Redis is down.
 */
export function createMatchingProducer(
  redisUrl: string,
  queueName: string = MATCHING_QUEUE_NAME,
): MatchingProducer {
  const connection = createRedisClient(redisUrl, { enableOfflineQueue: false, maxRetriesPerRequest: 1 });
  const queue = new Queue<{ runId: string }>(queueName, {
    connection,
    defaultJobOptions: MATCHING_JOB_OPTIONS,
  });
  queue.on('error', () => undefined);

  return {
    async enqueue(runId: string): Promise<void> {
      let timer: NodeJS.Timeout | undefined;
      const timeout = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('Queue timed out')), ENQUEUE_TIMEOUT_MS);
      });
      try {
        await Promise.race([queue.add('match', { runId }, { jobId: runId }), timeout]);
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
