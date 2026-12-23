import { Queue, type JobsOptions } from 'bullmq';
import type { ExtractionQueue } from './extraction.service.js';
import { createRedisClient } from './redis-connection.js';

export const EXTRACTION_QUEUE_NAME = 'extraction';

/** How long the API waits for Redis before telling the user extraction is unavailable. */
const ENQUEUE_TIMEOUT_MS = 3000;

/**
 * Retries are for transient faults only (a browser crash, a network blip); the worker marks
 * everything deterministic as failed without throwing. The job id is the task id, so submitting
 * the same task twice cannot create two jobs.
 */
export const EXTRACTION_JOB_OPTIONS: JobsOptions = {
  attempts: 2,
  backoff: { type: 'exponential', delay: 5000 },
  removeOnComplete: { age: 60 * 60, count: 1000 },
  removeOnFail: { age: 24 * 60 * 60, count: 1000 },
};

export interface ExtractionProducer extends ExtractionQueue {
  close(): Promise<void>;
}

/**
 * The API's end of the queue. The payload is the task id and nothing else: no URL, no user, no
 * secrets. `enableOfflineQueue: false` makes a call fail at once when Redis is down instead of
 * waiting for it to come back.
 */
export function createExtractionProducer(
  redisUrl: string,
  queueName: string = EXTRACTION_QUEUE_NAME,
): ExtractionProducer {
  const connection = createRedisClient(redisUrl, { enableOfflineQueue: false, maxRetriesPerRequest: 1 });
  const queue = new Queue<{ taskId: string }>(queueName, {
    connection,
    defaultJobOptions: EXTRACTION_JOB_OPTIONS,
  });
  queue.on('error', () => undefined);

  return {
    async enqueue(taskId: string, options: { background?: boolean; retry?: number } = {}): Promise<void> {
      let timer: NodeJS.Timeout | undefined;
      const timeout = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('Queue timed out')), ENQUEUE_TIMEOUT_MS);
      });
      const jobId = options.retry === undefined ? taskId : `${taskId}-${options.retry}`;
      try {
        await Promise.race([
          queue.add(
            'extract',
            { taskId },
            { jobId, ...(options.background === true && { priority: 10 }) },
          ),
          timeout,
        ]);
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
