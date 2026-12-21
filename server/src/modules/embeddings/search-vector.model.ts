import { model, Schema, type Types } from 'mongoose';
import {
  EMBEDDING_DIMENSIONS,
  EMBEDDING_KINDS,
  type EmbeddingKind,
} from './embedding.config.js';

export interface ISearchVector {
  kind: EmbeddingKind;
  /** A Job or a User id. */
  ownerId: Types.ObjectId;
  /** Over the model id, revision and cut text; self-describing so another model's vector is ignored. */
  contentHash: string;
  /** Text to embed; removed once embedded. */
  text: string | null;
  /** 384 32-bit floats as raw little-endian bytes; null until embedded. */
  vector: Buffer | null;
  createdAt: Date;
  updatedAt: Date;
}

export type SearchVectorDocument = ISearchVector & { _id: Types.ObjectId };

const searchVectorSchema = new Schema<ISearchVector>(
  {
    kind: { type: String, enum: EMBEDDING_KINDS, required: true },
    ownerId: { type: Schema.Types.ObjectId, required: true },
    contentHash: { type: String, required: true },
    text: { type: String, default: null },
    vector: { type: Buffer, default: null },
  },
  { timestamps: true },
);

searchVectorSchema.index({ kind: 1, ownerId: 1 }, { unique: true });

export const SearchVector = model<ISearchVector>('SearchVector', searchVectorSchema);

/** Raw bytes of a stored vector, accepting Buffer, Uint8Array and BSON Binary from `.lean()`. */
function vectorBytes(value: unknown): Uint8Array | null {
  if (value instanceof Uint8Array) {
    return value;
  }
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const record = value as { buffer?: unknown; position?: unknown };
  if (!(record.buffer instanceof Uint8Array)) {
    return null;
  }
  if (
    typeof record.position === 'number' &&
    record.position > 0 &&
    record.position <= record.buffer.byteLength
  ) {
    return record.buffer.subarray(0, record.position);
  }
  return record.buffer;
}

export function vectorByteLength(value: unknown): number | null {
  const bytes = vectorBytes(value);
  return bytes ? bytes.byteLength : null;
}

/** Stores a Float32Array as the raw bytes of its little-endian float32 values. */
export function encodeVector(vector: Float32Array): Buffer {
  const bytes = Buffer.alloc(vector.length * 4);
  for (let index = 0; index < vector.length; index += 1) {
    bytes.writeFloatLE(vector[index] ?? 0, index * 4);
  }
  return bytes;
}

/**
 * Reads raw bytes into a new Float32Array. The bytes are copied first because a Buffer's byteOffset
 * is not necessarily a multiple of four, and the copy is read through a DataView as little-endian.
 */
export function decodeVector(value: unknown): Float32Array | null {
  const bytes = vectorBytes(value);
  if (!bytes || bytes.byteLength % 4 !== 0) {
    return null;
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const view = new DataView(copy.buffer, copy.byteOffset, copy.byteLength);
  const vector = new Float32Array(copy.byteLength / 4);
  for (let index = 0; index < vector.length; index += 1) {
    vector[index] = view.getFloat32(index * 4, true);
  }
  return vector;
}

export function isCompleteVector(value: unknown): boolean {
  return vectorByteLength(value) === EMBEDDING_DIMENSIONS * 4;
}
