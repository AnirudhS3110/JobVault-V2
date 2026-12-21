import { Types } from 'mongoose';
import { Job } from '../jobs/job.model.js';
import { JobPreferences } from '../job-preferences/job-preferences.model.js';
import { cutEmbeddingText } from './embedding.text.js';
import type { EmbeddingRequestItem, EmbeddingsService } from './embeddings.service.js';
import { isCompleteVector, SearchVector } from './search-vector.model.js';

/** One fixed line for any index failure; never includes job text, preferences or error details. */
export const SEARCH_INDEX_FAILURE_LOG = 'Search index update failed';

export function reportSearchIndexFailure(): void {
  console.error(SEARCH_INDEX_FAILURE_LOG);
}

export interface SearchableJob {
  _id: Types.ObjectId | string;
  title: string;
  skills: readonly string[];
  employmentType: string | null;
  location: string | null;
  description: string | null;
  visibility: string;
  deletedAt?: Date | null;
}

export interface SearchablePreferences {
  roles: readonly string[];
  skills: readonly string[];
  locations: readonly string[];
  jobTypes: readonly string[];
  summary: string | null;
}

export const SEARCH_INDEX_BATCH_SIZE = 500;

/** Title, skills, employment type, location, then the start of the description, cut to 2000 chars. */
export function buildJobSearchText(job: SearchableJob): string {
  const parts = [
    job.title,
    job.skills.length > 0 ? `Skills: ${job.skills.join(', ')}` : null,
    job.employmentType ? `Employment type: ${job.employmentType}` : null,
    job.location ? `Location: ${job.location}` : null,
    job.description ? `Description: ${job.description}` : null,
  ].filter((part): part is string => part !== null && part.trim().length > 0);
  return cutEmbeddingText(parts.join('\n'));
}

/** Roles, skills, locations, job types, then the summary, cut to 2000 chars. */
export function buildPreferencesSearchText(preferences: SearchablePreferences): string {
  const parts = [
    preferences.roles.length > 0 ? `Roles: ${preferences.roles.join(', ')}` : null,
    preferences.skills.length > 0 ? `Skills: ${preferences.skills.join(', ')}` : null,
    preferences.locations.length > 0 ? `Locations: ${preferences.locations.join(', ')}` : null,
    preferences.jobTypes.length > 0 ? `Job types: ${preferences.jobTypes.join(', ')}` : null,
    preferences.summary ? `Summary: ${preferences.summary}` : null,
  ].filter((part): part is string => part !== null && part.trim().length > 0);
  return cutEmbeddingText(parts.join('\n'));
}

let embeddings: EmbeddingsService | null = null;
const tails = new Map<string, Promise<void>>();

/** Configured once at API start-up. Unconfigured, as in most tests, every call is a no-op. */
export function configureSearchIndex(service: EmbeddingsService | null): void {
  embeddings = service;
  tails.clear();
}

export function isSearchIndexConfigured(): boolean {
  return embeddings !== null;
}

function isIndexableJob(job: Pick<SearchableJob, 'visibility' | 'deletedAt'>): boolean {
  return (
    !job.deletedAt &&
    (job.visibility === 'PUBLIC' || job.visibility === 'COMMUNITY')
  );
}

/** Runs operations for one owner in call order without making the caller wait for earlier ones. */
function schedule(key: string, task: () => Promise<void>): Promise<void> {
  const previous = tails.get(key) ?? Promise.resolve();
  const run = previous.then(task, task);
  const tail = run.then(
    () => undefined,
    () => undefined,
  );
  tails.set(key, tail);
  void tail.then(() => {
    if (tails.get(key) === tail) {
      tails.delete(key);
    }
  });
  return run;
}

export function indexJob(job: SearchableJob): Promise<void> {
  const service = embeddings;
  if (!service) {
    return Promise.resolve();
  }
  const id = job._id.toString();
  return schedule(`JOB:${id}`, async () => {
    if (!isIndexableJob(job)) {
      await service.remove('JOB', [id]);
      return;
    }
    await service.request([{ kind: 'JOB', ownerId: id, text: buildJobSearchText(job) }]);
  });
}

export function removeJobs(jobIds: readonly string[]): Promise<void> {
  const service = embeddings;
  const unique = [...new Set(jobIds)];
  if (!service || unique.length === 0) {
    return Promise.resolve();
  }
  return Promise.all(
    unique.map((id) =>
      schedule(`JOB:${id}`, () => service.remove('JOB', [id])),
    ),
  ).then(() => undefined);
}

export function indexPreferences(
  userId: string,
  preferences: SearchablePreferences,
): Promise<void> {
  const service = embeddings;
  if (!service) {
    return Promise.resolve();
  }
  return schedule(`PREFERENCES:${userId}`, () =>
    service.request([
      { kind: 'PREFERENCES', ownerId: userId, text: buildPreferencesSearchText(preferences) },
    ]),
  );
}

export function removePreferences(userId: string): Promise<void> {
  const service = embeddings;
  if (!service) {
    return Promise.resolve();
  }
  return schedule(`PREFERENCES:${userId}`, () => service.remove('PREFERENCES', [userId]));
}

/** Requests vectors for a batch of jobs without keeping their descriptions. */
export async function indexJobs(jobs: readonly SearchableJob[]): Promise<void> {
  const service = embeddings;
  if (!service || jobs.length === 0) {
    return;
  }
  const items: EmbeddingRequestItem[] = [];
  const removeIds: string[] = [];
  for (const job of jobs) {
    const id = job._id.toString();
    if (!isIndexableJob(job)) {
      removeIds.push(id);
    } else {
      items.push({ kind: 'JOB', ownerId: id, text: buildJobSearchText(job) });
    }
  }
  if (removeIds.length > 0) {
    await service.remove('JOB', removeIds);
  }
  if (items.length > 0) {
    await service.request(items);
  }
}

/** Loads finished job vectors for the given ids; callers split large lists into chunks. */
export async function loadJobVectors(jobIds: readonly string[]): Promise<Map<string, Float32Array>> {
  const service = embeddings;
  if (!service || jobIds.length === 0) {
    return new Map();
  }
  return service.load('JOB', [...jobIds]);
}

export async function waitForPreferencesVector(
  userId: string,
  preferences: SearchablePreferences,
  timeoutMs: number,
): Promise<Float32Array | null> {
  const service = embeddings;
  if (!service) {
    return null;
  }
  const text = buildPreferencesSearchText(preferences);
  return service.waitFor('PREFERENCES', userId, service.hashText(text), timeoutMs);
}

export interface RepairSearchIndexOptions {
  shouldStop?: () => boolean;
  batchSize?: number;
}

interface ExistingVectorRow {
  ownerId: Types.ObjectId;
  contentHash: string;
  vector?: unknown;
}

async function syncJobBatch(service: EmbeddingsService, jobs: SearchableJob[]): Promise<void> {
  if (jobs.length === 0) {
    return;
  }
  const ids = jobs.map((job) => new Types.ObjectId(job._id.toString()));
  const rows = await SearchVector.find({ kind: 'JOB', ownerId: { $in: ids } })
    .select('ownerId contentHash vector')
    .lean<ExistingVectorRow[]>();
  const byOwner = new Map(rows.map((row) => [row.ownerId.toString(), row]));
  const items: EmbeddingRequestItem[] = [];
  for (const job of jobs) {
    const id = job._id.toString();
    const text = buildJobSearchText(job);
    const contentHash = service.hashText(text);
    const row = byOwner.get(id);
    if (row && row.contentHash === contentHash && isCompleteVector(row.vector)) {
      continue;
    }
    items.push({ kind: 'JOB', ownerId: id, text });
  }
  if (items.length > 0) {
    await service.request(items);
  }
}

interface PreferencesSource {
  userId: Types.ObjectId;
  roles: string[];
  skills: string[];
  locations: string[];
  jobTypes: string[];
  summary: string | null;
}

async function syncPreferencesBatch(
  service: EmbeddingsService,
  preferences: PreferencesSource[],
): Promise<void> {
  if (preferences.length === 0) {
    return;
  }
  const ids = preferences.map((entry) => entry.userId);
  const rows = await SearchVector.find({ kind: 'PREFERENCES', ownerId: { $in: ids } })
    .select('ownerId contentHash vector')
    .lean<ExistingVectorRow[]>();
  const byOwner = new Map(rows.map((row) => [row.ownerId.toString(), row]));
  const items: EmbeddingRequestItem[] = [];
  for (const entry of preferences) {
    const id = entry.userId.toString();
    const text = buildPreferencesSearchText(entry);
    const contentHash = service.hashText(text);
    const row = byOwner.get(id);
    if (row && row.contentHash === contentHash && isCompleteVector(row.vector)) {
      continue;
    }
    items.push({ kind: 'PREFERENCES', ownerId: id, text });
  }
  if (items.length > 0) {
    await service.request(items);
  }
}

async function removeOrphanJobVectors(
  service: EmbeddingsService,
  batchSize: number,
  shouldStop: () => boolean,
): Promise<void> {
  const cursor = SearchVector.find({ kind: 'JOB' })
    .select('ownerId')
    .batchSize(batchSize)
    .lean<{ ownerId: Types.ObjectId }[]>()
    .cursor();
  let batch: string[] = [];
  const flush = async (): Promise<void> => {
    if (batch.length === 0) {
      return;
    }
    const ids = batch.map((id) => new Types.ObjectId(id));
    const alive = await Job.find(
      { _id: { $in: ids }, deletedAt: null, visibility: { $in: ['PUBLIC', 'COMMUNITY'] } },
      '_id',
    ).lean<{ _id: Types.ObjectId }[]>();
    const aliveIds = new Set(alive.map((job) => job._id.toString()));
    const orphaned = batch.filter((id) => !aliveIds.has(id));
    if (orphaned.length > 0) {
      await service.remove('JOB', orphaned);
    }
    batch = [];
  };
  for await (const row of cursor) {
    if (shouldStop()) {
      return;
    }
    batch.push(row.ownerId.toString());
    if (batch.length >= batchSize) {
      await flush();
    }
  }
  await flush();
}

async function removeOrphanPreferencesVectors(
  service: EmbeddingsService,
  batchSize: number,
  shouldStop: () => boolean,
): Promise<void> {
  const cursor = SearchVector.find({ kind: 'PREFERENCES' })
    .select('ownerId')
    .batchSize(batchSize)
    .lean<{ ownerId: Types.ObjectId }[]>()
    .cursor();
  let batch: string[] = [];
  const flush = async (): Promise<void> => {
    if (batch.length === 0) {
      return;
    }
    const ids = batch.map((id) => new Types.ObjectId(id));
    const alive = await JobPreferences.find({ userId: { $in: ids } }, 'userId').lean<
      { userId: Types.ObjectId }[]
    >();
    const aliveIds = new Set(alive.map((entry) => entry.userId.toString()));
    const orphaned = batch.filter((id) => !aliveIds.has(id));
    if (orphaned.length > 0) {
      await service.remove('PREFERENCES', orphaned);
    }
    batch = [];
  };
  for await (const row of cursor) {
    if (shouldStop()) {
      return;
    }
    batch.push(row.ownerId.toString());
    if (batch.length >= batchSize) {
      await flush();
    }
  }
  await flush();
}

/**
 * Start-up repair: requests missing or outdated vectors for every PUBLIC/COMMUNITY job that is
 * not deleted and for every saved preferences record, and removes vectors whose job is gone,
 * deleted or PRIVATE, or whose preferences no longer exist.
 */
export async function repairSearchVectors(options: RepairSearchIndexOptions = {}): Promise<void> {
  const service = embeddings;
  if (!service) {
    return;
  }
  const batchSize = options.batchSize ?? SEARCH_INDEX_BATCH_SIZE;
  const shouldStop = options.shouldStop ?? (() => false);

  const jobCursor = Job.find({
    deletedAt: null,
    visibility: { $in: ['PUBLIC', 'COMMUNITY'] },
  })
    .select('_id title skills employmentType location description visibility deletedAt')
    .batchSize(batchSize)
    .lean<SearchableJob[]>()
    .cursor();
  let jobBatch: SearchableJob[] = [];
  for await (const job of jobCursor) {
    if (shouldStop()) {
      return;
    }
    jobBatch.push(job);
    if (jobBatch.length >= batchSize) {
      await syncJobBatch(service, jobBatch);
      jobBatch = [];
    }
  }
  await syncJobBatch(service, jobBatch);

  const preferencesCursor = JobPreferences.find({})
    .select('userId roles skills locations jobTypes summary')
    .batchSize(batchSize)
    .lean<PreferencesSource[]>()
    .cursor();
  let preferencesBatch: PreferencesSource[] = [];
  for await (const preferences of preferencesCursor) {
    if (shouldStop()) {
      return;
    }
    preferencesBatch.push(preferences);
    if (preferencesBatch.length >= batchSize) {
      await syncPreferencesBatch(service, preferencesBatch);
      preferencesBatch = [];
    }
  }
  await syncPreferencesBatch(service, preferencesBatch);

  await removeOrphanJobVectors(service, batchSize, shouldStop);
  await removeOrphanPreferencesVectors(service, batchSize, shouldStop);
}
