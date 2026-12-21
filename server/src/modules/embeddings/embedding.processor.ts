import { Types } from 'mongoose';
import { EMBEDDING_DIMENSIONS, type EmbeddingKind } from './embedding.config.js';
import type { Embedder } from './embedder.js';
import { encodeVector, SearchVector } from './search-vector.model.js';

/*
 * BOUNDARY (docs/DECISIONS.md J3, AC10): this file runs in the worker process. It may read
 * SearchVector (id, hash, kind and text) and write only `vector` and the removal of `text`,
 * always matching on the content hash. It must never import or use Jobs or Applications.
 */

export interface EmbeddingJobPayload {
  vectorId: string;
  contentHash: string;
}

export interface EmbeddingLogEvent {
  vectorId: string;
  outcome: 'DONE' | 'SKIPPED' | 'FAILED';
}

export interface EmbeddingProcessorDeps {
  embedder: Embedder;
  /** Receives the vector id and outcome only: never the stored text or an error message. */
  log?: (event: EmbeddingLogEvent) => void;
}

interface PendingRow {
  _id: Types.ObjectId;
  kind: EmbeddingKind;
  text: string | null;
}

/**
 * Embeds one SearchVector. Missing, replaced and already finished records are skipped. Any failure
 * is rethrown as a fixed error without the text, so BullMQ retries and nothing private is logged.
 */
export async function processEmbedding(
  payload: EmbeddingJobPayload,
  deps: EmbeddingProcessorDeps,
): Promise<void> {
  const log = deps.log ?? (() => undefined);
  try {
    if (!Types.ObjectId.isValid(payload.vectorId)) {
      log({ vectorId: payload.vectorId, outcome: 'SKIPPED' });
      return;
    }
    const record = await SearchVector.findOne({
      _id: payload.vectorId,
      contentHash: payload.contentHash,
      vector: null,
    })
      .select('_id kind text')
      .lean<PendingRow>();
    if (!record || typeof record.text !== 'string') {
      log({ vectorId: payload.vectorId, outcome: 'SKIPPED' });
      return;
    }

    const vector = await deps.embedder.embed(record.kind, record.text);
    if (!(vector instanceof Float32Array) || vector.length !== EMBEDDING_DIMENSIONS) {
      throw new Error('Unexpected embedding length');
    }
    const encoded = encodeVector(vector);
    const result = await SearchVector.updateOne(
      { _id: record._id, contentHash: payload.contentHash, vector: null },
      { $set: { vector: encoded, text: null } },
    );
    log({
      vectorId: payload.vectorId,
      outcome: result.matchedCount > 0 ? 'DONE' : 'SKIPPED',
    });
  } catch {
    log({ vectorId: payload.vectorId, outcome: 'FAILED' });
    // Fixed message: raw errors can contain the stored text or connection details.
    throw new Error('Embedding processing failed');
  }
}
