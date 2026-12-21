import { Queue, type JobsOptions } from 'bullmq';
import type { EmbeddingQueue } from './embeddings.service.js';
import { createRedisClient } from '../extraction/redis-connection.js';

export const EMBEDDING_QUEUE_NAME = 'embedding';

/** How long the API waits for Redis before leaving the record pending for a later call. */
const ENQUEUE_TIMEOUT_MS = 3000;

export const EMBEDDING_JOB_OPTIONS: JobsOptions = {
  attempts: 3,
  backoff: { type: 'exponential', delay: 5000 },
  removeOnComplete: true,
  removeOnFail: true,
};

export interface EmbeddingProducer extends EmbeddingQueue {
  enqueue(vectorId: string, contentHash: string): Promise<void>;
  close(): Promise<void>;
}

/** BullMQ job ids must not contain ":". */
export function embeddingJobId(vectorId: string, contentHash: string): string {
  return `${vectorId.replaceAll(':', '_')}_${contentHash.replaceAll(':', '_')}`;
}

async function withTimeout<T>(promise: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error('Queue timed out')), ENQUEUE_TIMEOUT_MS);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The API's end of the embedding queue. The payload is the vector record id and content hash and
 * nothing else: no job text, no user. `enableOfflineQueue: false` fails at once when Redis is down.
 */
export function createEmbeddingProducer(
  redisUrl: string,
  queueName: string = EMBEDDING_QUEUE_NAME,
): EmbeddingProducer {
  const connection = createRedisClient(redisUrl, { enableOfflineQueue: false, maxRetriesPerRequest: 1 });
  const queue = new Queue<{ vectorId: string; contentHash: string }>(queueName, {
    connection,
    defaultJobOptions: EMBEDDING_JOB_OPTIONS,
  });
  queue.on('error', () => undefined);

  async function enqueueMany(items: { vectorId: string; contentHash: string }[]): Promise<void> {
    if (items.length === 0) {
      return;
    }
    const jobs = items.map((item) => ({
      name: 'embed',
      data: item,
      opts: { ...EMBEDDING_JOB_OPTIONS, jobId: embeddingJobId(item.vectorId, item.contentHash) },
    }));
    await withTimeout(queue.addBulk(jobs));
  }

  return {
    enqueue(vectorId: string, contentHash: string): Promise<void> {
      return enqueueMany([{ vectorId, contentHash }]);
    },
    enqueueMany,
    async close(): Promise<void> {
      try {
        await queue.close();
      } catch {
        // Only called while shutting down; BullMQ throws when closing a queue that never connected.
      }
      connection.disconnect();
    },
  };
}
