import mongoose from 'mongoose';
import { describe, expect, it } from 'vitest';
import { createEmbeddingProducer, embeddingJobId } from './embedding.queue.js';

describe('embeddingJobId', () => {
  it('combines both values without a colon', () => {
    const id = embeddingJobId(new mongoose.Types.ObjectId().toString(), 'a'.repeat(64));

    expect(id).toContain('a'.repeat(64));
    expect(id).not.toContain(':');
  });
});

describe('createEmbeddingProducer', () => {
  it('fails fast, without hanging, when Redis cannot be reached', async () => {
    const producer = createEmbeddingProducer('redis://127.0.0.1:1');
    const started = Date.now();

    const error = await producer
      .enqueueMany([
        {
          vectorId: new mongoose.Types.ObjectId().toString(),
          contentHash: 'b'.repeat(64),
        },
      ])
      .then(
        () => null,
        (err: unknown) => err,
      );

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).not.toMatch(/ioredis|install/i);
    expect(Date.now() - started).toBeLessThan(5000);
    await producer.close();
  });
});
