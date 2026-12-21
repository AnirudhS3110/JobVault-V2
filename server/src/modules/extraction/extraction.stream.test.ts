import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import mongoose from 'mongoose';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../app.js';
import { callbackPath, registerFakeGoogleStrategy } from '../../test/auth.js';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from '../../test/database.js';
import { User } from '../auth/user.model.js';
import type { ExtractionEvents } from './extraction.events.js';
import { ExtractionTask } from './extraction.model.js';
import { createExtractionStreams, type ExtractionStreams } from './extraction.stream.js';

// Streams never end by themselves, so these tests use a real listening server and fetch.

const alice = { sub: 'google-alice', email: 'alice@example.com', email_verified: true, name: 'Alice' };
const bob = { sub: 'google-bob', email: 'bob@example.com', email_verified: true, name: 'Bob' };

/** Stands in for Redis: `change` is what a message from the worker does. */
function fakeEvents() {
  const listeners = new Map<string, Set<() => void>>();
  const events: ExtractionEvents = {
    subscribe(taskId, listener) {
      const set = listeners.get(taskId) ?? new Set();
      set.add(listener);
      listeners.set(taskId, set);
      return () => set.delete(listener);
    },
  };
  return {
    events,
    change: (taskId: string) => listeners.get(taskId)?.forEach((listener) => listener()),
    count: (taskId: string) => listeners.get(taskId)?.size ?? 0,
  };
}

let server: Server;
let base: string;
let fake: ReturnType<typeof fakeEvents>;
let streams: ExtractionStreams;
const aborts: AbortController[] = [];

async function listen(options: Partial<Parameters<typeof createExtractionStreams>[0]> = {}): Promise<void> {
  fake = fakeEvents();
  streams = createExtractionStreams({ events: fake.events, ...options });
  const app = createApp({ extraction: { streams } });
  registerFakeGoogleStrategy();
  await start(app);
}

async function start(app: ReturnType<typeof createApp>): Promise<void> {
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

async function signIn(claims: object): Promise<string> {
  const res = await fetch(base + callbackPath(claims), { redirect: 'manual' });
  return (res.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
}

async function newTask(email: string): Promise<string> {
  const user = await User.findOne({ email });
  const task = await ExtractionTask.create({ userId: user?._id, sourceUrl: 'https://example.com/jobs/1' });
  return task.id;
}

interface Message {
  task: Record<string, unknown> & { stage: string; status: string };
}

async function open(taskId: string, cookie: string) {
  const abort = new AbortController();
  aborts.push(abort);
  const res = await fetch(`${base}/api/extractions/${taskId}/events`, { headers: { cookie }, signal: abort.signal });
  const reader = res.body?.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  /** The next raw block, or null when the server ended the stream. */
  async function nextBlock(): Promise<string | null> {
    while (!buffer.includes('\n\n')) {
      const chunk = await reader?.read();
      if (!chunk || chunk.done) return null;
      buffer += chunk.value;
    }
    const end = buffer.indexOf('\n\n');
    const block = buffer.slice(0, end);
    buffer = buffer.slice(end + 2);
    return block;
  }
  async function next(): Promise<Message | null> {
    for (;;) {
      const block = await nextBlock();
      if (block === null) return null;
      if (block.startsWith('event: task\n')) return JSON.parse(block.slice(block.indexOf('data: ') + 6)) as Message;
    }
  }
  return { res, next, nextBlock, abort };
}

async function setStage(taskId: string, fields: Record<string, unknown>): Promise<void> {
  await ExtractionTask.updateOne({ _id: taskId }, { $set: fields });
}

beforeAll(async () => {
  await startTestDatabase();
  await Promise.all([User.init(), ExtractionTask.init()]);
});
afterAll(stopTestDatabase);
beforeEach(async () => {
  await clearTestDatabase();
  await listen();
});
afterEach(async () => {
  vi.restoreAllMocks();
  aborts.splice(0).forEach((abort) => abort.abort());
  streams.close();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

async function restart(options: Parameters<typeof listen>[0]): Promise<void> {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  await listen(options);
}

describe('GET /api/extractions/:id/events', () => {
  it('sends the task as it is, then every change, and ends when it is finished', async () => {
    const cookie = await signIn(alice);
    const id = await newTask(alice.email);
    const stream = await open(id, cookie);

    expect(stream.res.status).toBe(200);
    expect(stream.res.headers.get('content-type')).toContain('text/event-stream');
    expect(stream.res.headers.get('cache-control')).toContain('no-cache');
    const first = await stream.next();
    expect(first?.task).toMatchObject({ id, status: 'QUEUED', stage: 'QUEUED' });
    expect(first?.task).not.toHaveProperty('userId');

    await setStage(id, { status: 'PROCESSING', stage: 'OPENING_PAGE' });
    fake.change(id);
    expect((await stream.next())?.task.stage).toBe('OPENING_PAGE');

    await setStage(id, { status: 'COMPLETED', stage: 'COMPLETED' });
    fake.change(id);
    expect((await stream.next())?.task.status).toBe('COMPLETED');
    expect(await stream.next()).toBeNull();
    expect(fake.count(id)).toBe(0);
  });

  it('answers a finished task with one message and ends', async () => {
    const cookie = await signIn(alice);
    const id = await newTask(alice.email);
    await setStage(id, { status: 'FAILED', stage: 'FAILED', errorCode: 'PAGE_TIMEOUT' });
    const stream = await open(id, cookie);

    expect((await stream.next())?.task.status).toBe('FAILED');
    expect(await stream.next()).toBeNull();
  });

  it('refuses signed-out callers, malformed ids and other people’s tasks before streaming', async () => {
    const aliceCookie = await signIn(alice);
    const bobCookie = await signIn(bob);
    const id = await newTask(alice.email);

    expect((await open(id, '')).res.status).toBe(401);
    expect((await open('nope', aliceCookie)).res.status).toBe(400);
    expect((await open(new mongoose.Types.ObjectId().toString(), aliceCookie)).res.status).toBe(404);
    const foreign = await open(id, bobCookie);
    expect(foreign.res.status).toBe(404);
    expect(foreign.res.headers.get('content-type')).toContain('application/json');
    expect(fake.count(id)).toBe(0);
  });

  it('allows a limited number of streams per user and frees the place of a closed one', async () => {
    await restart({ maxPerUser: 2 });
    const aliceCookie = await signIn(alice);
    const bobCookie = await signIn(bob);
    const id = await newTask(alice.email);
    const first = await open(id, aliceCookie);
    await open(id, aliceCookie);

    const third = await open(id, aliceCookie);
    expect(third.res.status).toBe(429);
    expect(await third.res.text().catch(() => '')).toBeDefined();
    expect((await open(await newTask(bob.email), bobCookie)).res.status).toBe(200);

    first.abort.abort();
    await vi.waitFor(() => expect(fake.count(id)).toBe(1));
    expect((await open(id, aliceCookie)).res.status).toBe(200);
  });

  it('answers 503 when there is no Redis', async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    const app = createApp();
    registerFakeGoogleStrategy();
    await start(app);
    const cookie = await signIn(alice);
    const id = await newTask(alice.email);

    expect((await open(id, cookie)).res.status).toBe(503);
  });

  it('keeps quiet connections open with comments and ends them after the maximum time', async () => {
    await restart({ heartbeatMs: 40, maxDurationMs: 400 });
    const cookie = await signIn(alice);
    const id = await newTask(alice.email);
    const stream = await open(id, cookie);
    await stream.next();

    expect(await stream.nextBlock()).toMatch(/^:/);
    expect(await stream.next()).toBeNull();
    expect(fake.count(id)).toBe(0);
  });

  it('close() ends every stream, so the server can stop', async () => {
    const cookie = await signIn(alice);
    const id = await newTask(alice.email);
    const stream = await open(id, cookie);
    await stream.next();

    streams.close();

    expect(await stream.next()).toBeNull();
    expect(fake.count(id)).toBe(0);
  });
});
