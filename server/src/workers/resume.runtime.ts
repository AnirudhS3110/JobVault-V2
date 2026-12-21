import { UnrecoverableError, Worker } from 'bullmq';
import { z } from 'zod';
import { createRedisClient } from '../modules/extraction/redis-connection.js';
import { processResumeRead, type ResumeProcessorDeps } from '../modules/resume/resume.processor.js';
import { RESUME_QUEUE_NAME } from '../modules/resume/resume.queue.js';

/*
 * The worker's end of the resume queue. It talks to the API only through Redis, and to MongoDB
 * only through the processor, which writes Resume status, draft and errorCode and nothing else.
 */

const payloadSchema = z.object({ readId: z.uuid() });

export interface ResumeWorkerOptions {
  redisUrl: string;
  deps: ResumeProcessorDeps;
  /** Defaults to 3: resume reads mostly wait for Gemini on their own keys. */
  concurrency?: number;
  queueName?: string;
  /** Receives job id and error class only; never messages, payloads or secrets. */
  log?: (message: string) => void;
}

export interface ResumeWorkerHandle {
  worker: Worker;
  close(): Promise<void>;
}

export function startResumeWorker(options: ResumeWorkerOptions): ResumeWorkerHandle {
  const log = options.log ?? (() => undefined);
  const connection = createRedisClient(options.redisUrl, { maxRetriesPerRequest: null });

  const worker = new Worker(
    options.queueName ?? RESUME_QUEUE_NAME,
    async (job) => {
      const payload = payloadSchema.safeParse(job.data);
      if (!payload.success) {
        // A malformed payload can never succeed: do not retry it.
        throw new UnrecoverableError('Invalid job payload');
      }
      await processResumeRead(payload.data.readId, options.deps, {
        attempt: job.attemptsMade + 1,
        maxAttempts: job.opts.attempts ?? 1,
      });
    },
    {
      connection,
      concurrency: options.concurrency ?? 3,
    },
  );

  worker.on('error', (error) => log(`resume queue error: ${error.name}`));
  worker.on('failed', (job, error) => log(`resume job ${job?.id ?? '?'} failed: ${error.name}`));

  return {
    worker,
    async close(): Promise<void> {
      await worker.close();
      connection.disconnect();
    },
  };
}
