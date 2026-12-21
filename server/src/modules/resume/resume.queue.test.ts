import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createResumeProducer } from './resume.queue.js';

describe('createResumeProducer', () => {
  it('fails fast, without hanging, when Redis cannot be reached', async () => {
    // Port 1 refuses connections; no Redis is involved in this test.
    const producer = createResumeProducer('redis://127.0.0.1:1');
    const started = Date.now();

    const error = await producer.enqueue(randomUUID()).then(
      () => null,
      (err: unknown) => err,
    );

    expect(error).toBeInstanceOf(Error);
    // Guards against passing for the wrong reason, such as a missing package.
    expect((error as Error).message).not.toMatch(/ioredis|install/i);
    expect(Date.now() - started).toBeLessThan(5000);
    await producer.close();
  });
});
