import { UnrecoverableError, Worker } from 'bullmq';
import { z } from 'zod';
import { createRedisClient } from '../modules/extraction/redis-connection.js';
import { processMatchRun, type MatchingProcessorDeps } from '../modules/matching/matching.processor.js';
import { MATCHING_QUEUE_NAME } from '../modules/matching/matching.queue.js';

/*
 * The worker's end of the matching queue. It talks to the API only through Redis, and to MongoDB
 * only through the processor, which reads MatchRun copies and writes MatchRun progress and
 * JobMatch records.
 */

const payloadSchema = z.object({ runId: z.string().regex(/^[0-9a-fA-F]{24}$/) });

export interface MatchingWorkerOptions {
  redisUrl: string;
  deps: MatchingProcessorDeps;
  /** Defaults to 1: one run at a time, matching the plan's concurrency. */
  concurrency?: number;
  queueName?: string;
  /** Receives job id and error class only; never messages, payloads or secrets. */
  log?: (message: string) => void;
}

export interface MatchingWorkerHandle {
  worker: Worker;
  close(): Promise<void>;
}

export function startMatchingWorker(options: MatchingWorkerOptions): MatchingWorkerHandle {
  const log = options.log ?? (() => undefined);
  const connection = createRedisClient(options.redisUrl, { maxRetriesPerRequest: null });

  const worker = new Worker(
    options.queueName ?? MATCHING_QUEUE_NAME,
    async (job) => {
      const payload = payloadSchema.safeParse(job.data);
      if (!payload.success) {
        // A malformed payload can never succeed: do not retry it.
        throw new UnrecoverableError('Invalid job payload');
      }
      await processMatchRun(payload.data.runId, options.deps, {
        attempt: job.attemptsMade + 1,
        maxAttempts: job.opts.attempts ?? 1,
      });
    },
    {
      connection,
      concurrency: options.concurrency ?? 1,
      // The queue carries run ids only; the processor uses this worker's connection/mongoose.
    },
  );

  worker.on('error', (error) => log(`matching queue error: ${error.name}`));
  worker.on('failed', (job, error) => log(`matching job ${job?.id ?? '?'} failed: ${error.name}`));

  return {
    worker,
    async close(): Promise<void> {
      await worker.close();
      connection.disconnect();
    },
  };
}
