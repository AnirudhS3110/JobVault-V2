import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { Queue } from 'bullmq';
import { Types } from 'mongoose';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createRedisClient, parseRedisUrl } from '../modules/extraction/redis-connection.js';
import { Resume } from '../modules/resume/resume.model.js';
import { createResumeProducer } from '../modules/resume/resume.queue.js';
import { startTestDatabase, stopTestDatabase } from '../test/database.js';
import { isReachable } from '../test/service-available.js';
import { createSecretBox } from '../utils/secret-box.js';
import { startResumeWorker } from './resume.runtime.js';

// Real Redis and the real queue consumer; Gemini and the user's key are faked.
const redisUrl = process.env.REDIS_URL ?? 'redis://localhost:6379';
const redis = parseRedisUrl(redisUrl);
const available = await isReachable(redis.host, redis.port);

const SECRET = 'a1'.repeat(32);
const PDF = Buffer.from('%PDF-1.7 a resume');

describe.skipIf(!available)('a resume through the real queue', () => {
  const queueName = `resume-test-${randomUUID()}`;

  beforeAll(startTestDatabase);
  afterAll(async () => {
    const connection = createRedisClient(redisUrl, { maxRetriesPerRequest: null });
    const queue = new Queue(queueName, { connection });
    await queue.obliterate({ force: true });
    await queue.close();
    connection.disconnect();
    await stopTestDatabase();
  });

  it('is decrypted, read and stored as a draft', async () => {
    const userId = new Types.ObjectId();
    const readId = randomUUID();
    await Resume.create({
      userId,
      file: createSecretBox(SECRET).sealBytes(PDF, `resume:${userId.toString()}`),
      sizeBytes: PDF.length,
      uploadedAt: new Date(),
      readId,
      readRequestedAt: new Date(),
    });
    const files: Buffer[] = [];
    const producer = createResumeProducer(redisUrl, queueName);
    const worker = startResumeWorker({
      redisUrl,
      queueName,
      deps: {
        encryptionSecret: SECRET,
        models: ['fake-model'],
        readKey: () => Promise.resolve({ apiKey: 'fake-key', markRejected: () => Promise.resolve() }),
        createTransport: () => ({
          generate: (request) => {
            if (request.file) {
              files.push(request.file.data);
            }
            return Promise.resolve(JSON.stringify({ roles: ['Backend developer'], skills: ['Node.js'] }));
          },
        }),
      },
    });

    try {
      await producer.enqueue(readId);
      await vi.waitFor(async () => expect((await Resume.findOne({ readId }))?.status).toBe('READY'), { timeout: 15_000 });
    } finally {
      await worker.close();
      await producer.close();
    }

    expect((await Resume.findOne({ readId }))?.draft).toMatchObject({ roles: ['Backend developer'], skills: ['Node.js'] });
    expect(files).toEqual([PDF]);
  });
});
