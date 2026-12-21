import { createHash } from 'node:crypto';
import { Types, type AnyBulkWriteOperation } from 'mongoose';
import {
  EMBEDDING_DIMENSIONS,
  EMBEDDING_MODEL_ID,
  EMBEDDING_MODEL_REVISION,
  type EmbeddingKind,
} from './embedding.config.js';
import { cutEmbeddingText } from './embedding.text.js';
import {
  decodeVector,
  isCompleteVector,
  SearchVector,
  vectorByteLength,
  type ISearchVector,
} from './search-vector.model.js';

export interface EmbeddingQueueItem {
  vectorId: string;
  contentHash: string;
}

export interface EmbeddingQueue {
  enqueueMany(items: EmbeddingQueueItem[]): Promise<void>;
}

export interface EmbeddingRequestItem {
  kind: EmbeddingKind;
  ownerId: string;
  text: string;
}

export interface EmbeddingsServiceOptions {
  /** `null` when Redis is not configured: records are still stored pending. */
  queue: EmbeddingQueue | null;
}

export const EMBEDDING_POLL_INTERVAL_MS = 200;

const MODEL_TAG = createHash('sha256')
  .update(`${EMBEDDING_MODEL_ID}\0${EMBEDDING_MODEL_REVISION}`)
  .digest('hex')
  .slice(0, 16);
const HASH_PREFIX = `${MODEL_TAG}-`;

interface ExistingRow {
  _id: Types.ObjectId;
  kind: EmbeddingKind;
  ownerId: Types.ObjectId;
  contentHash: string;
  text?: string | null;
  vector?: unknown;
}

interface NormalizedItem {
  key: string;
  kind: EmbeddingKind;
  ownerId: Types.ObjectId;
  ownerIdString: string;
  text: string;
  contentHash: string;
}

function rowKey(kind: EmbeddingKind, ownerId: string): string {
  return `${kind}:${ownerId}`;
}

function isCurrentHash(contentHash: string): boolean {
  return contentHash.startsWith(HASH_PREFIX);
}

/** Self-describing hash: the model tag lets load ignore vectors left by an older model. */
function hashEmbeddingText(text: string): string {
  const digest = createHash('sha256')
    .update(EMBEDDING_MODEL_ID)
    .update('\0')
    .update(EMBEDDING_MODEL_REVISION)
    .update('\0')
    .update(cutEmbeddingText(text))
    .digest('hex');
  return `${HASH_PREFIX}${digest}`;
}

export function similarity(a: Float32Array, b: Float32Array): number {
  if (a.length !== b.length) {
    throw new RangeError('Vectors must have the same length');
  }
  let sum = 0;
  for (let index = 0; index < a.length; index += 1) {
    sum += (a[index] ?? 0) * (b[index] ?? 0);
  }
  return sum;
}

function isDuplicateKeyError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const record = error as { code?: unknown; writeErrors?: unknown };
  if (record.code === 11000) {
    return true;
  }
  if (Array.isArray(record.writeErrors)) {
    return record.writeErrors.some((writeError) => {
      if (typeof writeError !== 'object' || writeError === null) {
        return false;
      }
      return (writeError as { code?: unknown }).code === 11000;
    });
  }
  return false;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function createEmbeddingsService(options: EmbeddingsServiceOptions) {
  const { queue } = options;

  function normalize(items: EmbeddingRequestItem[]): NormalizedItem[] {
    const unique = new Map<string, NormalizedItem>();
    for (const item of items) {
      const key = rowKey(item.kind, item.ownerId);
      unique.set(key, {
        key,
        kind: item.kind,
        ownerId: new Types.ObjectId(item.ownerId),
        ownerIdString: item.ownerId,
        text: cutEmbeddingText(item.text),
        contentHash: hashEmbeddingText(item.text),
      });
    }
    return [...unique.values()];
  }

  async function readExisting(items: NormalizedItem[]): Promise<Map<string, ExistingRow>> {
    if (items.length === 0) {
      return new Map();
    }
    const byKind = new Map<EmbeddingKind, Types.ObjectId[]>();
    for (const item of items) {
      const ids = byKind.get(item.kind) ?? [];
      ids.push(item.ownerId);
      byKind.set(item.kind, ids);
    }
    const selectors = [...byKind.entries()].map(([kind, ownerIds]) => ({
      kind,
      ownerId: { $in: ownerIds },
    }));
    const rows = await SearchVector.find({ $or: selectors })
      .select('_id kind ownerId contentHash text vector')
      .lean<ExistingRow[]>();
    const map = new Map<string, ExistingRow>();
    for (const row of rows) {
      map.set(rowKey(row.kind, row.ownerId.toString()), row);
    }
    return map;
  }

  function buildOperations(
    items: NormalizedItem[],
    existing: Map<string, ExistingRow>,
  ): AnyBulkWriteOperation<ISearchVector>[] {
    const operations: AnyBulkWriteOperation<ISearchVector>[] = [];
    for (const item of items) {
      const current = existing.get(item.key);
      if (!current) {
        operations.push({
          updateOne: {
            filter: { kind: item.kind, ownerId: item.ownerId },
            update: {
              $set: { contentHash: item.contentHash, text: item.text, vector: null },
              $setOnInsert: { kind: item.kind, ownerId: item.ownerId },
            },
            upsert: true,
          },
        });
        continue;
      }

      if (current.contentHash === item.contentHash) {
        if (isCompleteVector(current.vector)) {
          continue;
        }
        const bytes = vectorByteLength(current.vector);
        if (bytes !== null) {
          // A malformed vector is reset so the job can run again.
          operations.push({
            updateOne: {
              filter: { _id: current._id, contentHash: item.contentHash },
              update: { $set: { text: item.text, vector: null } },
            },
          });
        } else if (current.text !== item.text) {
          operations.push({
            updateOne: {
              filter: { _id: current._id, contentHash: item.contentHash, vector: null },
              update: { $set: { text: item.text } },
            },
          });
        }
        continue;
      }

      operations.push({
        updateOne: {
          filter: { _id: current._id },
          update: {
            $set: { contentHash: item.contentHash, text: item.text, vector: null },
          },
        },
      });
    }
    return operations;
  }

  async function writeChanges(items: NormalizedItem[]): Promise<Map<string, ExistingRow>> {
    for (let attempt = 0; ; attempt += 1) {
      const existing = await readExisting(items);
      const operations = buildOperations(items, existing);
      if (operations.length === 0) {
        return existing;
      }
      try {
        await SearchVector.bulkWrite(operations, { ordered: false });
        return await readExisting(items);
      } catch (error) {
        // Another request inserted the same owner between our read and our upsert.
        if (isDuplicateKeyError(error) && attempt < 2) {
          continue;
        }
        throw error;
      }
    }
  }

  async function request(items: EmbeddingRequestItem[]): Promise<void> {
    const normalized = normalize(items);
    if (normalized.length === 0) {
      return;
    }
    const current = await writeChanges(normalized);

    const jobs: EmbeddingQueueItem[] = [];
    for (const item of normalized) {
      const row = current.get(item.key);
      if (!row || row.contentHash !== item.contentHash || isCompleteVector(row.vector)) {
        continue;
      }
      jobs.push({ vectorId: row._id.toString(), contentHash: item.contentHash });
    }
    if (!queue || jobs.length === 0) {
      return;
    }
    try {
      await queue.enqueueMany(jobs);
    } catch {
      // The records stay pending with their text and are queued again by a later call.
    }
  }

  async function remove(kind: EmbeddingKind, ownerIds: string[]): Promise<void> {
    if (ownerIds.length === 0) {
      return;
    }
    await SearchVector.deleteMany({
      kind,
      ownerId: { $in: ownerIds.map((ownerId) => new Types.ObjectId(ownerId)) },
    });
  }

  async function load(kind: EmbeddingKind, ownerIds: string[]): Promise<Map<string, Float32Array>> {
    const result = new Map<string, Float32Array>();
    if (ownerIds.length === 0) {
      return result;
    }
    const rows = await SearchVector.find({
      kind,
      ownerId: { $in: ownerIds.map((ownerId) => new Types.ObjectId(ownerId)) },
      vector: { $ne: null },
    })
      .select('ownerId contentHash vector')
      .lean<ExistingRow[]>();
    for (const row of rows) {
      if (!isCurrentHash(row.contentHash)) {
        continue;
      }
      const vector = decodeVector(row.vector);
      if (!vector || vector.length !== EMBEDDING_DIMENSIONS) {
        continue;
      }
      result.set(row.ownerId.toString(), vector);
    }
    return result;
  }

  async function currentHashes(kind: EmbeddingKind, ownerIds: string[]): Promise<Map<string, string>> {
    const result = new Map<string, string>();
    if (ownerIds.length === 0) {
      return result;
    }
    const rows = await SearchVector.find({
      kind,
      ownerId: { $in: ownerIds.map((ownerId) => new Types.ObjectId(ownerId)) },
      vector: { $ne: null },
    })
      .select('ownerId contentHash vector')
      .lean<ExistingRow[]>();
    for (const row of rows) {
      if (!isCurrentHash(row.contentHash) || !isCompleteVector(row.vector)) {
        continue;
      }
      result.set(row.ownerId.toString(), row.contentHash);
    }
    return result;
  }

  async function waitFor(
    kind: EmbeddingKind,
    ownerId: string,
    contentHash: string,
    timeoutMs: number,
  ): Promise<Float32Array | null> {
    const owner = new Types.ObjectId(ownerId);
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const row = await SearchVector.findOne({ kind, ownerId: owner, contentHash })
        .select('vector')
        .lean<{ vector?: unknown }>();
      if (row) {
        const vector = decodeVector(row.vector);
        if (vector && vector.length === EMBEDDING_DIMENSIONS) {
          return vector;
        }
      }
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        return null;
      }
      await sleep(Math.min(EMBEDDING_POLL_INTERVAL_MS, remaining));
    }
  }

  return {
    hashText: hashEmbeddingText,
    request,
    remove,
    load,
    currentHashes,
    waitFor,
    similarity,
  };
}

export type EmbeddingsService = ReturnType<typeof createEmbeddingsService>;
