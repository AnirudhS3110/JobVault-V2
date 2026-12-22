import mongoose from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from '../../test/database.js';
import { Job } from './job.model.js';

const base = {
  title: 'Backend Engineer',
  company: 'Acme',
  sourceUrl: 'https://example.com/jobs/1',
  visibility: 'PUBLIC' as const,
  createdBy: new mongoose.Types.ObjectId(),
};

beforeAll(async () => {
  await startTestDatabase();
  await Job.init();
});
afterAll(stopTestDatabase);
beforeEach(clearTestDatabase);

describe('Job model', () => {
  it('applies defaults for optional fields', async () => {
    const job = await Job.create(base);

    expect(job.description).toBeNull();
    expect(job.applicationUrl).toBeNull();
    expect(job.location).toBeNull();
    expect(job.employmentType).toBeNull();
    expect(job.experience).toBeNull();
    expect(job.salary).toBeNull();
    expect(job.internshipDuration).toBeNull();
    expect(job.closingDate).toBeNull();
    expect(job.deletedAt).toBeNull();
    expect(job.skills).toEqual([]);
    expect(job.contactEmails).toEqual([]);
    expect(job.contactPhones).toEqual([]);
    expect(job.createdAt).toBeInstanceOf(Date);
  });

  it.each(['title', 'company', 'sourceUrl', 'visibility', 'createdBy'] as const)(
    'requires %s',
    async (field) => {
      const data: Record<string, unknown> = { ...base };
      delete data[field];

      await expect(Job.create(data)).rejects.toThrow(/validation failed/i);
    },
  );

  it('rejects an unknown visibility', async () => {
    const data: Record<string, unknown> = { ...base, visibility: 'FRIENDS' };

    await expect(Job.create(data)).rejects.toThrow(/validation failed/i);
  });

  it('has no deletion reason until deleted, and only accepts known reasons', async () => {
    const job = await Job.create(base);
    expect(job.deletionReason).toBeNull();

    const data: Record<string, unknown> = { ...base, deletionReason: 'BORED' };
    await expect(Job.create(data)).rejects.toThrow(/validation failed/i);
    await expect(Job.create({ ...base, deletionReason: 'FAKE_OR_MISLEADING' })).resolves.toBeDefined();
  });

  it('has no application status field', () => {
    expect(Job.schema.path('status')).toBeUndefined();
  });

  it('builds the explore and my-contributions indexes', async () => {
    const indexes = await Job.collection.indexes();
    const keys = indexes.map((index) => JSON.stringify(index.key));

    expect(keys).toContain(JSON.stringify({ visibility: 1, deletedAt: 1, createdAt: -1, _id: -1 }));
    expect(keys).toContain(JSON.stringify({ createdBy: 1, deletedAt: 1, createdAt: -1, _id: -1 }));
  });
});
