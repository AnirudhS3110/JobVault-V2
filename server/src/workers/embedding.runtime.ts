import { UnrecoverableError, Worker } from 'bullmq';
import { z } from 'zod';
import { createRedisClient } from '../modules/extraction/redis-connection.js';
import {
  processEmbedding,
  type EmbeddingProcessorDeps,
} from '../modules/embeddings/embedding.processor.js';
import { EMBEDDING_QUEUE_NAME } from '../modules/embeddings/embedding.queue.js';

/*
 * The worker's end of the embedding queue. It talks to the API only through Redis, and to MongoDB
 * only through the processor, which writes SearchVector `vector` and removes `text`.
 */

const payloadSchema = z.object({
  vectorId: z.string().min(1),
  contentHash: z.string().min(1),
});

/** Embedding blocks the event loop; yield before starting the next job. */
const EMBEDDING_YIELD_MS = 10;

export interface EmbeddingWorkerOptions {
  redisUrl: string;
  deps: EmbeddingProcessorDeps;
  /** Defaults to 1. */
  concurrency?: number;
  queueName?: string;
  /** Receives job id and error class only; never messages, payloads or secrets. */
  log?: (message: string) => void;
}

export interface EmbeddingWorkerHandle {
  worker: Worker;
  close(): Promise<void>;
}

function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, EMBEDDING_YIELD_MS));
}

export function startEmbeddingWorker(options: EmbeddingWorkerOptions): EmbeddingWorkerHandle {
  const log = options.log ?? (() => undefined);
  const connection = createRedisClient(options.redisUrl, { maxRetriesPerRequest: null });

  const worker = new Worker(
    options.queueName ?? EMBEDDING_QUEUE_NAME,
    async (job) => {
      try {
        const payload = payloadSchema.safeParse(job.data);
        if (!payload.success) {
          // A malformed payload can never succeed: do not retry it.
          throw new UnrecoverableError('Invalid job payload');
        }
        await processEmbedding(payload.data, options.deps);
      } finally {
        await yieldToEventLoop();
      }
    },
    {
      connection,
      concurrency: options.concurrency ?? 1,
    },
  );

  worker.on('error', (error) => log(`embedding queue error: ${error.name}`));
  worker.on('failed', (job, error) => log(`embedding job ${job?.id ?? '?'} failed: ${error.name}`));

  return {
    worker,
    async close(): Promise<void> {
      await worker.close();
      connection.disconnect();
    },
  };
}
