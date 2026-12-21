import mongoose from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from '../../test/database.js';
import {
  createEmbeddingsService,
  similarity,
  type EmbeddingQueue,
  type EmbeddingQueueItem,
} from './embeddings.service.js';
import { decodeVector, encodeVector, SearchVector } from './search-vector.model.js';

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
  return Float32Array.from({ length: 384 }, (_, index) => ((index + offset) % 13) / 10);
}

beforeAll(async () => {
  await startTestDatabase();
  await SearchVector.init();
});
afterAll(stopTestDatabase);
beforeEach(clearTestDatabase);

describe('hashText and similarity', () => {
  it('hashes the model, revision and cut text deterministically', () => {
    const service = createEmbeddingsService({ queue: null });
    const base = 'Backend developer';

    expect(service.hashText(base)).toBe(service.hashText(base));
    expect(service.hashText(base)).not.toBe(service.hashText('Frontend developer'));
    expect(service.hashText(`${'a'.repeat(2000)}one`)).toBe(service.hashText(`${'a'.repeat(2000)}two`));
  });

  it('computes the dot product of two vectors', () => {
    const a = Float32Array.from([1, 2, 3]);
    const b = Float32Array.from([4, 5, 6]);

    expect(similarity(a, b)).toBe(32);
    expect(similarity(a, a)).toBe(14);
  });
});

describe('request', () => {
  it('creates and queues a new record', async () => {
    const queue = new FakeQueue();
    const service = createEmbeddingsService({ queue });
    const ownerId = new mongoose.Types.ObjectId().toString();
    const text = `${'a'.repeat(2000)}tail`;

    await service.request([{ kind: 'JOB', ownerId, text }]);

    const row = await SearchVector.findOne({ kind: 'JOB', ownerId }).lean();
    if (!row) {
      throw new Error('record missing');
    }
    expect(row.contentHash).toBe(service.hashText(text));
    expect(row.text).toBe('a'.repeat(2000));
    expect(row.vector).toBeNull();
    expect(queue.batches).toEqual([[{ vectorId: row._id.toString(), contentHash: row.contentHash }]]);
  });

  it('replaces a record whose hash changed, clears the old vector and queues the new hash', async () => {
    const queue = new FakeQueue();
    const service = createEmbeddingsService({ queue });
    const ownerId = new mongoose.Types.ObjectId();
    const oldHash = service.hashText('Old text');
    const created = await SearchVector.create({
      kind: 'JOB',
      ownerId,
      contentHash: oldHash,
      text: null,
      vector: encodeVector(makeVector()),
    });

    await service.request([{ kind: 'JOB', ownerId: ownerId.toString(), text: 'New text' }]);

    const row = await SearchVector.findById(created._id).lean();
    expect(row).toMatchObject({
      contentHash: service.hashText('New text'),
      text: 'New text',
      vector: null,
    });
    expect(queue.batches).toEqual([
      [{ vectorId: created._id.toString(), contentHash: service.hashText('New text') }],
    ]);
  });

  it('leaves an unchanged record with a vector alone and queues nothing', async () => {
    const queue = new FakeQueue();
    const service = createEmbeddingsService({ queue });
    const ownerId = new mongoose.Types.ObjectId();
    const text = 'Backend developer';
    const hash = service.hashText(text);
    const vector = encodeVector(makeVector());
    const created = await SearchVector.create({
      kind: 'JOB',
      ownerId,
      contentHash: hash,
      text: null,
      vector,
    });

    await service.request([{ kind: 'JOB', ownerId: ownerId.toString(), text }]);

    const row = await SearchVector.findById(created._id).lean();
    expect(row).not.toBeNull();
    expect(decodeVector(row?.vector)).toEqual(makeVector());
    expect(row?.contentHash).toBe(hash);
    expect(row?.updatedAt.getTime()).toBe(created.updatedAt.getTime());
    expect(queue.batches).toEqual([]);
  });

  it('queues an unchanged record that still has no vector', async () => {
    const queue = new FakeQueue();
    const service = createEmbeddingsService({ queue });
    const ownerId = new mongoose.Types.ObjectId();
    const text = 'Backend developer';
    const hash = service.hashText(text);
    const created = await SearchVector.create({
      kind: 'PREFERENCES',
      ownerId,
      contentHash: hash,
      text,
      vector: null,
    });

    await service.request([{ kind: 'PREFERENCES', ownerId: ownerId.toString(), text }]);

    expect(queue.batches).toEqual([[{ vectorId: created._id.toString(), contentHash: hash }]]);
  });

  it('does not throw when the queue is down; a later call queues the pending record again', async () => {
    const queue = new FakeQueue();
    queue.fail = true;
    const service = createEmbeddingsService({ queue });
    const ownerId = new mongoose.Types.ObjectId().toString();
    const text = 'Backend developer';

    await expect(service.request([{ kind: 'JOB', ownerId, text }])).resolves.toBeUndefined();

    const pending = await SearchVector.findOne({ kind: 'JOB', ownerId }).lean();
    expect(pending).toMatchObject({ text, vector: null, contentHash: service.hashText(text) });
    expect(queue.batches).toEqual([]);

    queue.fail = false;
    await service.request([{ kind: 'JOB', ownerId, text }]);

    expect(queue.batches).toEqual([
      [{ vectorId: pending?._id.toString(), contentHash: service.hashText(text) }],
    ]);
  });

  it('works without a queue and leaves the record pending', async () => {
    const service = createEmbeddingsService({ queue: null });
    const ownerId = new mongoose.Types.ObjectId().toString();

    await expect(
      service.request([{ kind: 'PREFERENCES', ownerId, text: 'Backend developer' }]),
    ).resolves.toBeUndefined();

    const row = await SearchVector.findOne({ kind: 'PREFERENCES', ownerId }).lean();
    expect(row).toMatchObject({
      text: 'Backend developer',
      vector: null,
      contentHash: service.hashText('Backend developer'),
    });
  });

  it('writes and queues 1000 items in bulk', async () => {
    const queue = new FakeQueue();
    const service = createEmbeddingsService({ queue });
    const items = Array.from({ length: 1000 }, (_, index) => ({
      kind: index % 2 === 0 ? ('JOB' as const) : ('PREFERENCES' as const),
      ownerId: new mongoose.Types.ObjectId().toString(),
      text: `Item ${index}`,
    }));

    await service.request(items);

    expect(await SearchVector.countDocuments()).toBe(1000);
    expect(queue.batches).toHaveLength(1);
    expect(queue.batches[0]).toHaveLength(1000);
  });

  it('uses the last item when the same owner appears twice in one call', async () => {
    const queue = new FakeQueue();
    const service = createEmbeddingsService({ queue });
    const ownerId = new mongoose.Types.ObjectId().toString();

    await service.request([
      { kind: 'JOB', ownerId, text: 'First text' },
      { kind: 'JOB', ownerId, text: 'Last text' },
    ]);

    const rows = await SearchVector.find({ kind: 'JOB', ownerId }).lean();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      text: 'Last text',
      contentHash: service.hashText('Last text'),
      vector: null,
    });
    expect(queue.batches).toHaveLength(1);
    expect(queue.batches[0]).toEqual([
      { vectorId: rows[0]?._id.toString(), contentHash: service.hashText('Last text') },
    ]);
  });

  it('handles two simultaneous requests for one owner', async () => {
    const queue = new FakeQueue();
    const service = createEmbeddingsService({ queue });
    const ownerId = new mongoose.Types.ObjectId().toString();

    await Promise.all([
      service.request([{ kind: 'JOB', ownerId, text: 'First simultaneous text' }]),
      service.request([{ kind: 'JOB', ownerId, text: 'Second simultaneous text' }]),
    ]);

    const rows = await SearchVector.find({ kind: 'JOB', ownerId }).lean();
    expect(rows).toHaveLength(1);
    const row = rows[0];
    if (!row) {
      throw new Error('record missing');
    }
    const expectedText = row.contentHash === service.hashText('First simultaneous text')
      ? 'First simultaneous text'
      : 'Second simultaneous text';
    expect(row.contentHash).toBe(service.hashText(expectedText));
    expect(row.text).toBe(expectedText);
    expect(row.vector).toBeNull();

    const queued = queue.batches.flat();
    expect(queued.some((job) => job.vectorId === row._id.toString() && job.contentHash === row.contentHash)).toBe(true);
  });
});

describe('remove, load, currentHashes and waitFor', () => {
  it('removes only the requested kind and owners', async () => {
    const service = createEmbeddingsService({ queue: null });
    const first = new mongoose.Types.ObjectId();
    const second = new mongoose.Types.ObjectId();
    await SearchVector.create({ kind: 'JOB', ownerId: first, contentHash: 'a', text: null, vector: encodeVector(makeVector()) });
    await SearchVector.create({ kind: 'JOB', ownerId: second, contentHash: 'b', text: null, vector: encodeVector(makeVector()) });
    await SearchVector.create({ kind: 'PREFERENCES', ownerId: first, contentHash: 'c', text: null, vector: encodeVector(makeVector()) });

    await service.remove('JOB', [first.toString()]);

    expect(await SearchVector.countDocuments({ kind: 'JOB', ownerId: first })).toBe(0);
    expect(await SearchVector.countDocuments()).toBe(2);
    await expect(service.remove('JOB', [])).resolves.toBeUndefined();
  });

  it('loads only finished vectors of the current model and right length', async () => {
    const service = createEmbeddingsService({ queue: null });
    const ownerIds = Array.from({ length: 5 }, () => new mongoose.Types.ObjectId());
    const [good, pending, otherModel, wrongLength, otherOwner] = ownerIds;
    if (!good || !pending || !otherModel || !wrongLength || !otherOwner) {
      throw new Error('setup failed');
    }
    const vector = makeVector();

    await SearchVector.create({
      kind: 'JOB',
      ownerId: good,
      contentHash: service.hashText('good'),
      text: null,
      vector: encodeVector(vector),
    });
    await SearchVector.create({
      kind: 'JOB',
      ownerId: pending,
      contentHash: service.hashText('pending'),
      text: 'pending',
      vector: null,
    });
    await SearchVector.create({
      kind: 'JOB',
      ownerId: otherModel,
      contentHash: `0000000000000000-${'a'.repeat(64)}`,
      text: null,
      vector: encodeVector(makeVector(2)),
    });
    await SearchVector.create({
      kind: 'JOB',
      ownerId: wrongLength,
      contentHash: service.hashText('wrong length'),
      text: null,
      vector: encodeVector(new Float32Array(10)),
    });
    await SearchVector.create({
      kind: 'JOB',
      ownerId: otherOwner,
      contentHash: service.hashText('other owner'),
      text: null,
      vector: encodeVector(makeVector(3)),
    });

    const loaded = await service.load('JOB', [good, pending, otherModel, wrongLength].map(String));

    expect([...loaded.keys()]).toEqual([good.toString()]);
    expect(loaded.get(good.toString())).toEqual(vector);
    expect(await service.load('JOB', [])).toEqual(new Map());
  });

  it('returns hashes only for records with a finished sensible vector', async () => {
    const service = createEmbeddingsService({ queue: null });
    const good = new mongoose.Types.ObjectId();
    const pending = new mongoose.Types.ObjectId();
    const otherModel = new mongoose.Types.ObjectId();
    const goodHash = service.hashText('good');

    await SearchVector.create({ kind: 'JOB', ownerId: good, contentHash: goodHash, text: null, vector: encodeVector(makeVector()) });
    await SearchVector.create({ kind: 'JOB', ownerId: pending, contentHash: service.hashText('pending'), text: 'pending', vector: null });
    await SearchVector.create({ kind: 'JOB', ownerId: otherModel, contentHash: `0000000000000000-${'b'.repeat(64)}`, text: null, vector: encodeVector(makeVector()) });

    const hashes = await service.currentHashes('JOB', [good, pending, otherModel].map(String));

    expect([...hashes.entries()]).toEqual([[good.toString(), goodHash]]);
  });

  it('waits for a vector to be written and returns null on timeout', async () => {
    const service = createEmbeddingsService({ queue: null });
    const ownerId = new mongoose.Types.ObjectId();
    const text = 'Backend developer';
    const hash = service.hashText(text);
    const vector = makeVector(4);
    await SearchVector.create({ kind: 'JOB', ownerId, contentHash: hash, text, vector: null });

    const waiting = service.waitFor('JOB', ownerId.toString(), hash, 3000);
    setTimeout(() => {
      void SearchVector.updateOne(
        { kind: 'JOB', ownerId, contentHash: hash },
        { $set: { vector: encodeVector(vector), text: null } },
      ).exec();
    }, 250);
    await expect(waiting).resolves.toEqual(vector);

    const otherOwner = new mongoose.Types.ObjectId();
    const otherHash = service.hashText('Pending');
    await SearchVector.create({ kind: 'JOB', ownerId: otherOwner, contentHash: otherHash, text: 'Pending', vector: null });
    await expect(service.waitFor('JOB', otherOwner.toString(), otherHash, 300)).resolves.toBeNull();
  });
});
