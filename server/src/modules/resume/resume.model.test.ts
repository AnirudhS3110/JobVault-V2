import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from '../../test/database.js';
import { createSecretBox } from '../../utils/secret-box.js';
import { Resume, RESUME_ERROR_CODES, RESUME_READ_TTL_SECONDS, RESUME_STATUSES, ResumeRead } from './resume.model.js';

const SECRET = 'a1'.repeat(32);

function base(): Record<string, unknown> {
  const userId = new mongoose.Types.ObjectId();
  const box = createSecretBox(SECRET);
  return {
    userId,
    file: box.sealBytes(Buffer.from('%PDF-1.7 resume'), `resume:${userId.toString()}`),
    sizeBytes: 15,
    uploadedAt: new Date(),
    readId: randomUUID(),
    readRequestedAt: new Date(),
  };
}

beforeAll(async () => {
  await startTestDatabase();
  await Promise.all([Resume.init(), ResumeRead.init()]);
});
afterAll(stopTestDatabase);
beforeEach(clearTestDatabase);

describe('Resume model', () => {
  it('starts QUEUED with no draft or error and stores the encrypted file', async () => {
    const data = base();
    const resume = await Resume.create(data);

    expect(resume.status).toBe('QUEUED');
    expect(resume.draft).toBeNull();
    expect(resume.errorCode).toBeNull();
    expect(resume.createdAt).toBeInstanceOf(Date);

    const loaded = await Resume.findById(resume.id).select('+file');
    expect(loaded?.file?.ciphertext).toBeInstanceOf(Buffer);
    expect(loaded?.file?.iv).toBeInstanceOf(Buffer);
    expect(loaded?.file?.authTag).toBeInstanceOf(Buffer);
  });

  it('never loads the file in ordinary queries', async () => {
    const resume = await Resume.create(base());

    const ordinary = await Resume.findById(resume.id).lean();
    if (!ordinary) {
      throw new Error('resume missing');
    }
    expect('file' in ordinary).toBe(false);
    expect(JSON.stringify(ordinary)).not.toContain('ciphertext');

    const withFile = await Resume.findById(resume.id).select('+file');
    expect(withFile?.file?.ciphertext).toBeInstanceOf(Buffer);
  });

  it.each(['status', 'errorCode'] as const)('rejects an unknown %s', async (field) => {
    const data = { ...base(), [field]: 'SOMETHING_ELSE' };

    await expect(Resume.create(data)).rejects.toThrow(/validation failed/i);
  });

  it('enforces one resume per user and a unique readId', async () => {
    const data = base();
    await Resume.create(data);

    await expect(Resume.create(base())).resolves.toBeDefined(); // another user
    await expect(Resume.create({ ...data, readId: randomUUID() })).rejects.toThrow(/duplicate key/i);
    await expect(Resume.create({ ...base(), readId: data.readId as string })).rejects.toThrow(/duplicate key/i);
  });

  it('exposes the documented statuses and error codes', () => {
    expect([...RESUME_STATUSES]).toEqual(['QUEUED', 'PROCESSING', 'READY', 'FAILED']);
    expect([...RESUME_ERROR_CODES]).toEqual([
      'AI_KEY_MISSING',
      'AI_KEY_REJECTED',
      'RATE_LIMITED',
      'NOTHING_FOUND',
      'TIMEOUT',
      'READ_FAILED',
      'QUEUE_UNAVAILABLE',
    ]);
  });

  it('builds unique indexes for userId and readId', async () => {
    const indexes = await Resume.collection.indexes();

    const userIndex = indexes.find((index) => JSON.stringify(index.key) === '{"userId":1}');
    const readIndex = indexes.find((index) => JSON.stringify(index.key) === '{"readId":1}');
    expect(userIndex?.unique).toBe(true);
    expect(readIndex?.unique).toBe(true);
  });
});

describe('ResumeRead model', () => {
  it('builds the 24-hour TTL index and the per-user time index', async () => {
    const indexes = await ResumeRead.collection.indexes();
    const ttl = indexes.find((index) => JSON.stringify(index.key) === '{"createdAt":1}');
    const perUser = indexes.find((index) => JSON.stringify(index.key) === '{"userId":1,"createdAt":1}');

    expect(ttl?.expireAfterSeconds).toBe(RESUME_READ_TTL_SECONDS);
    expect(ttl?.expireAfterSeconds).toBe(24 * 60 * 60);
    expect(perUser).toBeDefined();
  });

  it('records the user and creation time', async () => {
    const userId = new mongoose.Types.ObjectId();
    const record = await ResumeRead.create({ userId });

    expect(record.userId.toString()).toBe(userId.toString());
    expect(record.createdAt).toBeInstanceOf(Date);
  });
});
