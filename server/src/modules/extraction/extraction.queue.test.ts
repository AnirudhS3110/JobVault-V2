import { describe, expect, it } from 'vitest';
import { createExtractionProducer } from './extraction.queue.js';

describe('createExtractionProducer', () => {
  it('fails fast, without hanging, when Redis cannot be reached', async () => {
    // Port 1 refuses connections; no Redis is involved in this test.
    const producer = createExtractionProducer('redis://127.0.0.1:1');
    const started = Date.now();

    const error = await producer.enqueue('665f1c2e9b1e8a0012340001').then(
      () => null,
      (err: unknown) => err,
    );

    expect(error).toBeInstanceOf(Error);
    // Guards against passing for the wrong reason, such as a missing package.
    expect((error as Error).message).not.toMatch(/ioredis|install/i);
    expect(Date.now() - started).toBeLessThan(5000);
    await producer.close();
  });

  it('accepts the background and retry options, still failing fast without Redis', async () => {
    const producer = createExtractionProducer('redis://127.0.0.1:1');
    const started = Date.now();

    const error = await producer
      .enqueue('665f1c2e9b1e8a0012340001', { background: true, retry: 1766570400000 })
      .then(
        () => null,
        (err: unknown) => err,
      );

    expect(error).toBeInstanceOf(Error);
    expect(Date.now() - started).toBeLessThan(5000);
    await producer.close();
  });
});
