import mongoose from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from '../../test/database.js';
import type { Embedder } from './embedder.js';
import { createEmbeddingsService } from './embeddings.service.js';
import type { EmbeddingKind } from './embedding.config.js';
import {
  processEmbedding,
  type EmbeddingLogEvent,
} from './embedding.processor.js';
import { decodeVector, encodeVector, SearchVector } from './search-vector.model.js';

const SECRET_TEXT = 'PRIVATE-JOB-TEXT-MARKER Backend developer';

function makeVector(offset = 0): Float32Array {
  return Float32Array.from({ length: 384 }, (_, index) => ((index + offset) % 17) / 16);
}

interface FakeEmbedder extends Embedder {
  calls: { kind: EmbeddingKind; text: string }[];
}

function fakeEmbedder(
  handler?: (kind: EmbeddingKind, text: string) => Promise<Float32Array> | Float32Array,
): FakeEmbedder {
  const calls: { kind: EmbeddingKind; text: string }[] = [];
  return {
    calls,
    async embed(kind: EmbeddingKind, text: string): Promise<Float32Array> {
      calls.push({ kind, text });
      return handler ? handler(kind, text) : makeVector();
    },
  };
}

function service() {
  return createEmbeddingsService({ queue: null });
}

async function createPending(
  options: { kind?: EmbeddingKind; text?: string } = {},
): Promise<{ id: string; hash: string; ownerId: mongoose.Types.ObjectId }> {
  const kind = options.kind ?? 'JOB';
  const text = options.text ?? SECRET_TEXT;
  const hash = service().hashText(text);
  const ownerId = new mongoose.Types.ObjectId();
  const row = await SearchVector.create({
    kind,
    ownerId,
    contentHash: hash,
    text,
    vector: null,
  });
  return { id: row._id.toString(), hash, ownerId };
}

beforeAll(async () => {
  await startTestDatabase();
  await SearchVector.init();
});
afterAll(stopTestDatabase);
beforeEach(clearTestDatabase);

describe('processEmbedding', () => {
  it('embeds, stores the vector and removes the text', async () => {
    const { id, hash, ownerId } = await createPending();
    const embedder = fakeEmbedder();
    const logs: EmbeddingLogEvent[] = [];
    const vector = makeVector();

    await processEmbedding({ vectorId: id, contentHash: hash }, { embedder, log: (event) => logs.push(event) });

    expect(embedder.calls).toEqual([{ kind: 'JOB', text: SECRET_TEXT }]);
    const row = await SearchVector.findOne({ kind: 'JOB', ownerId }).lean();
    expect(row).toMatchObject({ contentHash: hash, text: null });
    expect(decodeVector(row?.vector)).toEqual(vector);
    expect(logs).toEqual([{ vectorId: id, outcome: 'DONE' }]);
    expect(JSON.stringify(logs)).not.toContain('PRIVATE-JOB-TEXT-MARKER');
  });

  it('skips a missing record, a replaced hash and an already finished record', async () => {
    const embedder = fakeEmbedder();
    await processEmbedding(
      { vectorId: new mongoose.Types.ObjectId().toString(), contentHash: 'missing' },
      { embedder },
    );

    const pending = await createPending();
    await processEmbedding({ vectorId: pending.id, contentHash: 'another-hash' }, { embedder });
    expect(embedder.calls).toEqual([]);

    await SearchVector.updateOne(
      { _id: pending.id },
      { $set: { vector: encodeVector(makeVector()), text: null } },
    );
    await processEmbedding({ vectorId: pending.id, contentHash: pending.hash }, { embedder });
    expect(embedder.calls).toEqual([]);
  });

  it('does not overwrite a record replaced while embedding', async () => {
    const { id, hash, ownerId } = await createPending();
    const newHash = service().hashText('Replacement text');
    const embedder = fakeEmbedder(async () => {
      await SearchVector.updateOne(
        { _id: id },
        { $set: { contentHash: newHash, text: 'Replacement text', vector: null } },
      );
      return makeVector();
    });

    await processEmbedding({ vectorId: id, contentHash: hash }, { embedder });

    const row = await SearchVector.findOne({ kind: 'JOB', ownerId }).lean();
    expect(row).toMatchObject({ contentHash: newHash, text: 'Replacement text', vector: null });
  });

  it('does not recreate a record deleted while embedding', async () => {
    const { id, hash } = await createPending();
    const embedder = fakeEmbedder(async () => {
      await SearchVector.deleteOne({ _id: id });
      return makeVector();
    });

    await processEmbedding({ vectorId: id, contentHash: hash }, { embedder });

    expect(await SearchVector.countDocuments()).toBe(0);
  });

  it('throws a safe error on failure so BullMQ retries, and succeeds on the next try', async () => {
    const { id, hash, ownerId } = await createPending();
    const logs: EmbeddingLogEvent[] = [];
    let attempts = 0;
    const embedder = fakeEmbedder(() => {
      attempts += 1;
      if (attempts === 1) {
        return Promise.reject(new Error(`failed to embed ${SECRET_TEXT}`));
      }
      return makeVector();
    });

    const error = await processEmbedding({ vectorId: id, contentHash: hash }, { embedder, log: (event) => logs.push(event) }).then(
      () => null,
      (err: unknown) => err,
    );
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).not.toContain('PRIVATE-JOB-TEXT-MARKER');
    expect((error as Error).stack ?? '').not.toContain('PRIVATE-JOB-TEXT-MARKER');
    expect(JSON.stringify(logs)).not.toContain('PRIVATE-JOB-TEXT-MARKER');
    expect(logs).toEqual([{ vectorId: id, outcome: 'FAILED' }]);

    const stillPending = await SearchVector.findOne({ kind: 'JOB', ownerId }).lean();
    expect(stillPending).toMatchObject({ contentHash: hash, text: SECRET_TEXT, vector: null });

    await processEmbedding({ vectorId: id, contentHash: hash }, { embedder, log: (event) => logs.push(event) });
    const done = await SearchVector.findOne({ kind: 'JOB', ownerId }).lean();
    expect(done).toMatchObject({ contentHash: hash, text: null });
    expect(decodeVector(done?.vector)).toEqual(makeVector());
  });
});
