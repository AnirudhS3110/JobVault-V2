import { createHash } from 'node:crypto';
import mongoose, { Types } from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from '../../test/database.js';
import { createJob, deleteJob, updateJob } from '../jobs/jobs.service.js';
import { Job } from '../jobs/job.model.js';
import type { CreateJobInput } from '../jobs/jobs.validation.js';
import { JobPreferences } from '../job-preferences/job-preferences.model.js';
import { deleteJobPreferences, saveJobPreferences } from '../job-preferences/job-preferences.service.js';
import { JobMatch } from '../matching/job-match.model.js';
import { MatchRun } from '../matching/match-run.model.js';
import {
  createEmbeddingsService,
  type EmbeddingQueue,
  type EmbeddingQueueItem,
} from './embeddings.service.js';
import { decodeVector, encodeVector, SearchVector } from './search-vector.model.js';
import {
  buildJobSearchText,
  buildPreferencesSearchText,
  configureSearchIndex,
  indexJob,
  repairSearchVectors,
  SEARCH_INDEX_FAILURE_LOG,
} from './search-index.js';

class FakeQueue implements EmbeddingQueue {
  batches: EmbeddingQueueItem[][] = [];
  fail = false;

  enqueueMany(items: EmbeddingQueueItem[]): Promise<void> {
    if (this.fail) {
      return Promise.reject(new Error('redis is down'));
    }
    this.batches.push(items.map((item) => ({ ...item })));
    return Promise.resolve();
  }
}

function makeVector(offset = 0): Float32Array {
  return Float32Array.from({ length: 384 }, (_, index) => ((index + offset) % 17) / 16);
}

const OWNER = new Types.ObjectId().toString();
const PREFERENCES = {
  roles: ['Backend developer'],
  skills: ['Node.js'],
  experienceYears: 1,
  summary: 'Built APIs',
  locations: ['Remote'],
  jobTypes: ['FULL_TIME' as const],
};

const JOB_INPUT: CreateJobInput = {
  title: 'Backend Engineer',
  company: 'Acme',
  description: 'Build APIs with Node.js',
  sourceUrl: 'https://example.com/job',
  applicationUrl: null,
  location: 'Remote',
  employmentType: 'Full-time',
  experience: null,
  salary: null,
  internshipDuration: null,
  skills: ['Node.js'],
  closingDate: null,
  department: null,
  visibility: 'PUBLIC',
  communityIds: [],
  contactEmails: [],
  contactPhones: [],
};

async function createTestJob(overrides: Partial<CreateJobInput> = {}) {
  return createJob(OWNER, { ...JOB_INPUT, ...overrides });
}

beforeAll(async () => {
  await startTestDatabase();
  await Promise.all([
    Job.init(),
    JobPreferences.init(),
    SearchVector.init(),
    MatchRun.init(),
    JobMatch.init(),
  ]);
});
afterAll(() => {
  configureSearchIndex(null);
  return stopTestDatabase();
});
beforeEach(async () => {
  await clearTestDatabase();
  configureSearchIndex(null);
  vi.restoreAllMocks();
});

describe('search texts', () => {
  it('builds job text in the documented order and cuts it to 2000 characters', () => {
    const description = `${'d'.repeat(2500)}TAIL-MARKER`;
    const text = buildJobSearchText({
      _id: new Types.ObjectId(),
      title: 'Backend Engineer',
      skills: ['Node.js', 'MongoDB'],
      employmentType: 'Full-time',
      location: 'Remote',
      description,
      visibility: 'PUBLIC',
    });

    expect(text.length).toBe(2000);
    expect(text).not.toContain('TAIL-MARKER');
    const title = text.indexOf('Backend Engineer');
    const skills = text.indexOf('Node.js');
    const type = text.indexOf('Full-time');
    const location = text.indexOf('Remote');
    const descriptionAt = text.indexOf('Description:');
    expect(title).toBeGreaterThanOrEqual(0);
    expect(skills).toBeGreaterThan(title);
    expect(type).toBeGreaterThan(skills);
    expect(location).toBeGreaterThan(type);
    expect(descriptionAt).toBeGreaterThan(location);
  });

  it('never sends contact emails or phone numbers to embeddings', () => {
    const job = {
      _id: new Types.ObjectId(),
      title: 'Backend Engineer',
      skills: ['Node.js'],
      employmentType: 'Full-time',
      location: 'Remote',
      description: 'Build APIs',
      visibility: 'PUBLIC',
      contactEmails: ['hr@acme.example'],
      contactPhones: ['+91 98765 43210'],
    };

    const text = buildJobSearchText(job);

    expect(text).not.toContain('hr@acme.example');
    expect(text).not.toContain('98765');
  });

  it('builds preferences text in the documented order and cuts it to 2000 characters', () => {
    const text = buildPreferencesSearchText({
      roles: ['Backend developer'],
      skills: ['Node.js'],
      locations: ['Remote'],
      jobTypes: ['FULL_TIME'],
      summary: `${'s'.repeat(2200)}TAIL-MARKER`,
    });

    expect(text.length).toBe(2000);
    expect(text).not.toContain('TAIL-MARKER');
    const roles = text.indexOf('Backend developer');
    const skills = text.indexOf('Node.js');
    const locations = text.indexOf('Remote');
    const types = text.indexOf('FULL_TIME');
    const summary = text.indexOf('Summary:');
    expect(roles).toBeGreaterThanOrEqual(0);
    expect(skills).toBeGreaterThan(roles);
    expect(locations).toBeGreaterThan(skills);
    expect(types).toBeGreaterThan(locations);
    expect(summary).toBeGreaterThan(types);
  });
});

describe('search index lifecycle', () => {
  it('does nothing when unconfigured', async () => {
    await createTestJob();
    await saveJobPreferences(OWNER, PREFERENCES);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(await SearchVector.countDocuments()).toBe(0);
  });

  it('keeps job vectors in step with create, edit, PRIVATE, PUBLIC again and delete', async () => {
    const queue = new FakeQueue();
    configureSearchIndex(createEmbeddingsService({ queue }));
    const job = await createTestJob();

    await vi.waitFor(async () => {
      const row = await SearchVector.findOne({ kind: 'JOB', ownerId: job.id }).lean();
      expect(row).not.toBeNull();
      expect(row?.text).toContain('Backend Engineer');
      expect(row?.vector).toBeNull();
    });
    const created = await SearchVector.findOne({ kind: 'JOB', ownerId: job.id }).lean();
    // The row is stored first and queued a moment later.
    await vi.waitFor(() => {
      expect(queue.batches.flat().map((item) => item.vectorId)).toContain(created?._id.toString());
    });

    await SearchVector.updateOne(
      { kind: 'JOB', ownerId: job.id },
      { $set: { vector: encodeVector(makeVector()), text: null } },
    );

    await updateJob(OWNER, job.id, { title: 'Platform Engineer', skills: ['Kubernetes'] });
    await vi.waitFor(async () => {
      const row = await SearchVector.findOne({ kind: 'JOB', ownerId: job.id }).lean();
      expect(row?.text).toContain('Platform Engineer');
      expect(row?.text).toContain('Kubernetes');
      expect(row?.vector).toBeNull();
      expect(row?.contentHash).not.toBe(created?.contentHash);
    });

    await updateJob(OWNER, job.id, { visibility: 'PRIVATE', communityIds: [] });
    await vi.waitFor(async () => {
      expect(await SearchVector.countDocuments({ kind: 'JOB', ownerId: job.id })).toBe(0);
    });

    await updateJob(OWNER, job.id, { visibility: 'PUBLIC' });
    await vi.waitFor(async () => {
      expect(await SearchVector.countDocuments({ kind: 'JOB', ownerId: job.id })).toBe(1);
    });

    await deleteJob(OWNER, job.id);
    await vi.waitFor(async () => {
      expect(await SearchVector.countDocuments({ kind: 'JOB', ownerId: job.id })).toBe(0);
    });
  });

  it('keeps preferences vectors in step with saving and deleting preferences', async () => {
    const queue = new FakeQueue();
    configureSearchIndex(createEmbeddingsService({ queue }));
    await saveJobPreferences(OWNER, PREFERENCES);

    await vi.waitFor(async () => {
      const row = await SearchVector.findOne({ kind: 'PREFERENCES', ownerId: OWNER }).lean();
      expect(row?.text).toContain('Backend developer');
      expect(row?.text).toContain('Node.js');
    });

    await saveJobPreferences(OWNER, { ...PREFERENCES, roles: ['Data engineer'] });
    await vi.waitFor(async () => {
      const row = await SearchVector.findOne({ kind: 'PREFERENCES', ownerId: OWNER }).lean();
      expect(row?.text).toContain('Data engineer');
      expect(row?.vector).toBeNull();
    });

    await deleteJobPreferences(OWNER);
    await vi.waitFor(async () => {
      expect(await SearchVector.countDocuments({ kind: 'PREFERENCES', ownerId: OWNER })).toBe(0);
    });
  });

  it('never fails or slows saving a job or preferences when indexing fails', async () => {
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(SearchVector, 'bulkWrite').mockRejectedValue(new Error('PRIVATE-JOB-TEXT database down'));
    configureSearchIndex(createEmbeddingsService({ queue: new FakeQueue() }));

    await expect(createTestJob({ description: 'PRIVATE-JOB-TEXT' })).resolves.toBeDefined();
    await expect(saveJobPreferences(OWNER, PREFERENCES)).resolves.toBeDefined();

    await vi.waitFor(() => {
      expect(errorLog).toHaveBeenCalledWith(SEARCH_INDEX_FAILURE_LOG);
    });
    expect(JSON.stringify(errorLog.mock.calls)).not.toContain('PRIVATE-JOB-TEXT');
  });

  it('still saves a job and preferences when the queue is down', async () => {
    const queue = new FakeQueue();
    queue.fail = true;
    configureSearchIndex(createEmbeddingsService({ queue }));

    const job = await createTestJob();
    await saveJobPreferences(OWNER, PREFERENCES);

    await vi.waitFor(async () => {
      expect(await SearchVector.countDocuments({ kind: 'JOB', ownerId: job.id })).toBe(1);
      expect(await SearchVector.countDocuments({ kind: 'PREFERENCES', ownerId: OWNER })).toBe(1);
    });
    expect(queue.batches).toEqual([]);
  });

  it('does not wait for indexing when the index write hangs', async () => {
    vi.spyOn(SearchVector, 'bulkWrite').mockImplementation(
      () => new Promise(() => undefined),
    );
    configureSearchIndex(createEmbeddingsService({ queue: new FakeQueue() }));

    const started = Date.now();
    await createTestJob();
    await saveJobPreferences(OWNER, PREFERENCES);
    expect(Date.now() - started).toBeLessThan(1000);
  });
});

describe('repairSearchVectors', () => {
  it('repairs missing and outdated vectors and removes orphaned, private and deleted ones', async () => {
    configureSearchIndex(null);
    const author = new Types.ObjectId().toString();
    const missing = await Job.create({
      title: 'Missing Vector Job',
      company: 'Acme',
      description: 'Needs a first vector',
      sourceUrl: 'https://example.com/missing',
      visibility: 'PUBLIC',
      createdBy: author,
    });
    const outdated = await Job.create({
      title: 'Outdated Vector Job',
      company: 'Acme',
      description: 'Changed text',
      sourceUrl: 'https://example.com/outdated',
      visibility: 'COMMUNITY',
      communityIds: [new Types.ObjectId()],
      createdBy: author,
    });
    const current = await Job.create({
      title: 'Current Vector Job',
      company: 'Acme',
      description: 'Already embedded',
      sourceUrl: 'https://example.com/current',
      visibility: 'PUBLIC',
      createdBy: author,
    });
    const privateJob = await Job.create({
      title: 'Private Job',
      company: 'Acme',
      description: 'Must lose its vector',
      sourceUrl: 'https://example.com/private',
      visibility: 'PRIVATE',
      createdBy: author,
    });
    const deletedJob = await Job.create({
      title: 'Deleted Job',
      company: 'Acme',
      description: 'Must lose its vector',
      sourceUrl: 'https://example.com/deleted',
      visibility: 'PUBLIC',
      deletedAt: new Date(),
      deletionReason: 'REMOVED_BY_CREATOR',
      createdBy: author,
    });
    const orphanJobId = new Types.ObjectId();
    const userId = new Types.ObjectId();
    const orphanUserId = new Types.ObjectId();
    await JobPreferences.create({ userId, ...PREFERENCES });

    const queue = new FakeQueue();
    const service = createEmbeddingsService({ queue });
    const currentText = buildJobSearchText(current);
    const currentVector = makeVector(3);
    await SearchVector.create([
      {
        kind: 'JOB',
        ownerId: outdated._id,
        contentHash: service.hashText('old text'),
        text: null,
        vector: encodeVector(makeVector(2)),
      },
      {
        kind: 'JOB',
        ownerId: current._id,
        contentHash: service.hashText(currentText),
        text: null,
        vector: encodeVector(currentVector),
      },
      {
        kind: 'JOB',
        ownerId: privateJob._id,
        contentHash: service.hashText('private'),
        text: null,
        vector: encodeVector(makeVector(4)),
      },
      {
        kind: 'JOB',
        ownerId: deletedJob._id,
        contentHash: service.hashText('deleted'),
        text: null,
        vector: encodeVector(makeVector(5)),
      },
      {
        kind: 'JOB',
        ownerId: orphanJobId,
        contentHash: service.hashText('orphan'),
        text: null,
        vector: encodeVector(makeVector(6)),
      },
      {
        kind: 'PREFERENCES',
        ownerId: orphanUserId,
        contentHash: service.hashText('orphan prefs'),
        text: null,
        vector: encodeVector(makeVector(7)),
      },
    ]);

    configureSearchIndex(service);
    await repairSearchVectors({ batchSize: 2 });

    const missingRow = await SearchVector.findOne({ kind: 'JOB', ownerId: missing._id }).lean();
    expect(missingRow?.text).toContain('Missing Vector Job');
    expect(missingRow?.vector).toBeNull();

    const outdatedRow = await SearchVector.findOne({ kind: 'JOB', ownerId: outdated._id }).lean();
    expect(outdatedRow?.text).toContain('Outdated Vector Job');
    expect(outdatedRow?.vector).toBeNull();
    expect(outdatedRow?.contentHash).toBe(service.hashText(buildJobSearchText(outdated)));

    const currentRow = await SearchVector.findOne({ kind: 'JOB', ownerId: current._id }).lean();
    expect(decodeVector(currentRow?.vector)).toEqual(currentVector);

    expect(await SearchVector.countDocuments({ ownerId: { $in: [privateJob._id, deletedJob._id, orphanJobId] } })).toBe(0);
    expect(await SearchVector.countDocuments({ kind: 'PREFERENCES', ownerId: orphanUserId })).toBe(0);

    const preferencesRow = await SearchVector.findOne({ kind: 'PREFERENCES', ownerId: userId }).lean();
    expect(preferencesRow?.text).toContain('Backend developer');
    expect(preferencesRow?.vector).toBeNull();

    expect(queue.batches.flat().length).toBeGreaterThanOrEqual(3);
    expect(queue.batches.flat().some((item) => item.vectorId === currentRow?._id.toString())).toBe(false);
  });

  it('replaces vectors made by the previous embedding model through repair alone', async () => {
    configureSearchIndex(null);
    const author = new Types.ObjectId().toString();
    const oldModelJob = await Job.create({
      title: 'Old Model Job',
      company: 'Acme',
      description: 'Needs a new vector',
      sourceUrl: 'https://example.com/old-model',
      visibility: 'PUBLIC',
      createdBy: author,
    });
    // The old bge-small hash prefix from before the model changed.
    const oldModelTag = createHash('sha256')
      .update('Xenova/bge-small-en-v1.5\0ea104dacec62c0de699686887e3f920caeb4f3e3')
      .digest('hex')
      .slice(0, 16);
    const oldHash = `${oldModelTag}-${createHash('sha256').update('old text').digest('hex')}`;

    const queue = new FakeQueue();
    const service = createEmbeddingsService({ queue });
    const oldVector = encodeVector(makeVector(9));
    await SearchVector.create({
      kind: 'JOB',
      ownerId: oldModelJob._id,
      contentHash: oldHash,
      text: null,
      vector: oldVector,
    });
    expect(await service.load('JOB', [oldModelJob._id.toString()])).toEqual(new Map());

    configureSearchIndex(service);
    await repairSearchVectors({ batchSize: 2 });

    const repaired = await SearchVector.findOne({ kind: 'JOB', ownerId: oldModelJob._id }).lean();
    const expectedText = buildJobSearchText(oldModelJob);
    expect(repaired?.contentHash).toBe(service.hashText(expectedText));
    expect(repaired?.text).toBe(expectedText);
    expect(repaired?.vector).toBeNull();
    expect(await service.load('JOB', [oldModelJob._id.toString()])).toEqual(new Map());
    expect(queue.batches.flat().some((item) => item.contentHash === repaired?.contentHash)).toBe(true);
  });

  it('does nothing when unconfigured', async () => {
    await Job.create({
      title: 'No Index',
      company: 'Acme',
      description: null,
      sourceUrl: 'https://example.com/none',
      visibility: 'PUBLIC',
      createdBy: OWNER,
    });
    await repairSearchVectors();
    expect(await SearchVector.countDocuments()).toBe(0);
  });

  it('stops between batches when asked to stop', async () => {
    configureSearchIndex(createEmbeddingsService({ queue: new FakeQueue() }));
    await Job.insertMany(
      Array.from({ length: 5 }, (_, index) => ({
        title: `Job ${index}`,
        company: 'Acme',
        description: null,
        sourceUrl: `https://example.com/${index}`,
        visibility: 'PUBLIC',
        createdBy: new mongoose.Types.ObjectId(),
      })),
    );

    await repairSearchVectors({ batchSize: 1, shouldStop: () => true });
    expect(await SearchVector.countDocuments()).toBe(0);
  });

  it('indexJob removes a job that is already private', async () => {
    configureSearchIndex(createEmbeddingsService({ queue: new FakeQueue() }));
    const ownerId = new Types.ObjectId();
    await SearchVector.create({
      kind: 'JOB',
      ownerId,
      contentHash: 'old',
      text: null,
      vector: encodeVector(makeVector()),
    });

    await indexJob({
      _id: ownerId,
      title: 'Now private',
      skills: [],
      employmentType: null,
      location: null,
      description: null,
      visibility: 'PRIVATE',
    });
    expect(await SearchVector.countDocuments({ kind: 'JOB', ownerId })).toBe(0);
  });
});
