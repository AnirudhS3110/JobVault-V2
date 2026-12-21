import mongoose from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from '../../test/database.js';
import { decodeVector, encodeVector, SearchVector } from './search-vector.model.js';

function testVector(seed = 1): Float32Array {
  return Float32Array.from({ length: 384 }, (_, index) => ((index * seed) % 29) / 16 - 0.75);
}

beforeAll(async () => {
  await startTestDatabase();
  await SearchVector.init();
});
afterAll(stopTestDatabase);
beforeEach(clearTestDatabase);

describe('SearchVector model', () => {
  it('stores and decodes a Float32Array as raw little-endian bytes', () => {
    const vector = testVector(3);
    const bytes = encodeVector(vector);

    expect(Buffer.isBuffer(bytes)).toBe(true);
    expect(bytes.byteLength).toBe(384 * 4);
    expect(decodeVector(bytes)).toEqual(vector);
    expect(bytes.readFloatLE(0)).toBeCloseTo(vector[0] ?? 0, 6);
  });

  it('round-trips a vector through MongoDB hydrated and lean reads', async () => {
    const vector = testVector(5);
    const ownerId = new mongoose.Types.ObjectId();
    const created = await SearchVector.create({
      kind: 'JOB',
      ownerId,
      contentHash: 'current-hash',
      text: 'Backend developer',
      vector: encodeVector(vector),
    });

    const hydrated = await SearchVector.findById(created._id);
    expect(hydrated).not.toBeNull();
    expect(decodeVector(hydrated?.vector)).toEqual(vector);

    const lean = await SearchVector.findById(created._id).lean();
    expect(lean).not.toBeNull();
    // Mongoose returns a BSON Binary for Buffer fields in lean results. It is not a Node Buffer,
    // and decodeVector must still read the same bytes.
    expect(lean?.vector).toBeDefined();
    expect(decodeVector(lean?.vector)).toEqual(vector);
    expect((lean?.vector as { _bsontype?: string } | null)?._bsontype).toBe('Binary');
  });

  it('decodes a byte view whose byteOffset is not a multiple of four', () => {
    const vector = testVector(7);
    const bytes = encodeVector(vector);
    const padded = Buffer.concat([Buffer.from([0]), bytes]);
    const unaligned = padded.subarray(1);

    expect(unaligned.byteOffset % 4).not.toBe(0);
    expect(decodeVector(unaligned)).toEqual(vector);
  });

  it('returns null for missing or malformed vector values', async () => {
    expect(decodeVector(null)).toBeNull();
    expect(decodeVector(undefined)).toBeNull();
    expect(decodeVector(Buffer.alloc(3))).toBeNull();
    expect(decodeVector('not bytes')).toBeNull();

    const doc = await SearchVector.create({
      kind: 'PREFERENCES',
      ownerId: new mongoose.Types.ObjectId(),
      contentHash: 'pending',
      text: 'Preferences text',
    });
    expect(doc.vector).toBeNull();
    expect(doc.text).toBe('Preferences text');
  });

  it('enforces one record per kind and owner', async () => {
    const ownerId = new mongoose.Types.ObjectId();
    await SearchVector.create({ kind: 'JOB', ownerId, contentHash: 'a', text: 'a' });

    await expect(
      SearchVector.create({ kind: 'JOB', ownerId, contentHash: 'b', text: 'b' }),
    ).rejects.toThrow(/duplicate key/i);
    await expect(
      SearchVector.create({ kind: 'PREFERENCES', ownerId, contentHash: 'b', text: 'b' }),
    ).resolves.toBeDefined();
  });
});
