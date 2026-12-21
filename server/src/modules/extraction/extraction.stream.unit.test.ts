import { EventEmitter } from 'node:events';
import type { Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import type { ExtractionTaskView } from './extraction.service.js';
import { createExtractionStreams } from './extraction.stream.js';

const view = (stage: string): ExtractionTaskView =>
  ({ id: 'a'.repeat(24), status: 'PROCESSING', stage }) as ExtractionTaskView;

class FakeResponse extends EventEmitter {
  written: string[] = [];
  writableEnded = false;
  writeHead = vi.fn();
  flushHeaders = vi.fn();
  write(text: string): boolean {
    this.written.push(text);
    return true;
  }
  end(): void {
    this.writableEnded = true;
  }
}

function setup() {
  let listener: () => void = () => undefined;
  const unsubscribe = vi.fn();
  const streams = createExtractionStreams({
    events: {
      subscribe: (_id, fn) => {
        listener = fn;
        return unsubscribe;
      },
    },
  });
  const reads: { resolve: (task: ExtractionTaskView) => void; reject: (error: Error) => void }[] = [];
  const read = vi.fn(() => new Promise<ExtractionTaskView>((resolve, reject) => reads.push({ resolve, reject })));
  const res = new FakeResponse();
  streams.open({ userId: 'u', taskId: 'a'.repeat(24), read, res: res as unknown as Response });
  return { res, reads, read, unsubscribe, change: () => listener() };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

describe('reads of one stream', () => {
  it('never overlap: changes during a read cause exactly one more read afterwards', async () => {
    const { res, reads, read, change } = setup();
    expect(read).toHaveBeenCalledTimes(1);
    change();
    change();
    expect(read).toHaveBeenCalledTimes(1);

    reads[0]?.resolve(view('OPENING_PAGE'));
    await settle();
    expect(read).toHaveBeenCalledTimes(2);
    reads[1]?.resolve(view('NORMALIZING'));
    await settle();

    expect(read).toHaveBeenCalledTimes(2);
    expect(res.written.join('')).toMatch(/OPENING_PAGE[\s\S]*NORMALIZING/);
    res.emit('close');
  });

  it('a failed read ends the stream and unsubscribes', async () => {
    const { res, reads, unsubscribe } = setup();
    reads[0]?.reject(new Error('database down'));
    await settle();
    expect(res.writableEnded).toBe(true);
    expect(res.written).toEqual([]);
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('a read that finishes after the browser left writes nothing', async () => {
    const { res, reads, unsubscribe } = setup();
    res.emit('close');
    reads[0]?.resolve(view('OPENING_PAGE'));
    await settle();
    expect(res.written).toEqual([]);
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });
});
