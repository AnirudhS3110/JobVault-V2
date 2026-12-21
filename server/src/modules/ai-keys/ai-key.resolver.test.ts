import mongoose from 'mongoose';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from '../../test/database.js';
import { createGeminiExtractor, GeminiApiError } from '../extraction/gemini.client.js';
import { AiKey } from './ai-key.model.js';
import { createAiResolver, type AiResolverEvent } from './ai-key.resolver.js';
import { createAiKeysService } from './ai-keys.service.js';

const SECRET = 'a1'.repeat(32);
const PAGE = 'Backend Engineer at Acme Corp';
const answer = {
  pageKind: 'ONE_JOB',
  title: 'Backend Engineer',
  company: 'Acme Corp',
  locations: [],
  employmentType: null,
  experience: null,
  salary: null,
  internshipDuration: null,
  skills: [],
  closingDate: null,
  descriptionFirstLine: null,
  descriptionLastLine: null,
};

const service = createAiKeysService({ encryptionSecret: SECRET, checkKey: () => Promise.resolve('VALID') });
const alice = new mongoose.Types.ObjectId().toString();
const bob = new mongoose.Types.ObjectId().toString();
const ALICE_KEY = 'fake-gemini-key-of-alice';
const BOB_KEY = 'fake-gemini-key-of-bob-00';

/** The real extractor over a fake Google that refuses the listed keys. */
function rig(refusedKeys: string[] = [], secret = SECRET, beforeAnswer: () => Promise<unknown> = () => Promise.resolve()) {
  const usedKeys: string[] = [];
  const events: AiResolverEvent[] = [];
  const resolve = createAiResolver({
    encryptionSecret: secret,
    createExtractor: (apiKey, onAuthFailed) =>
      createGeminiExtractor({
        models: ['model'],
        transport: {
          generate: async () => {
            usedKeys.push(apiKey);
            await beforeAnswer();
            if (refusedKeys.includes(apiKey)) {
              throw new GeminiApiError(401, 'refused');
            }
            return JSON.stringify(answer);
          },
        },
        onEvent: (event) => {
          if (event.type === 'auth_failed') onAuthFailed();
        },
      }),
    onEvent: (event) => events.push(event),
  });
  return { resolve, usedKeys, events };
}

const statusOf = async (userId: string) => (await service.getAiKey(userId)).key?.status;

beforeAll(async () => {
  await startTestDatabase();
  await AiKey.init();
});
afterAll(stopTestDatabase);
beforeEach(clearTestDatabase);
afterEach(() => {
  vi.restoreAllMocks();
});

describe('createAiResolver', () => {
  it("uses each user's own key", async () => {
    await service.saveAiKey(alice, ALICE_KEY);
    await service.saveAiKey(bob, BOB_KEY);
    const r = rig();

    expect(await (await r.resolve(alice))?.extract(PAGE)).toMatchObject({
      ok: true,
      reading: { fields: { company: 'Acme Corp' } },
    });
    await (await r.resolve(bob))?.extract(PAGE);

    expect(r.usedKeys).toEqual([ALICE_KEY, BOB_KEY]);
    expect(await statusOf(alice)).toBe('ACTIVE');
  });

  it('gives no reader to a user without a key', async () => {
    await service.saveAiKey(alice, ALICE_KEY);

    expect(await rig().resolve(bob)).toBeNull();
  });

  it('marks a refused key and stops using it, without affecting anyone else', async () => {
    await service.saveAiKey(alice, ALICE_KEY);
    await service.saveAiKey(bob, BOB_KEY);
    const r = rig([ALICE_KEY]);

    expect(await (await r.resolve(alice))?.extract(PAGE)).toEqual({ ok: false, reason: 'AUTH' });

    expect(await statusOf(alice)).toBe('REJECTED');
    expect(await r.resolve(alice)).toBeNull();
    expect(await (await r.resolve(bob))?.extract(PAGE)).toMatchObject({ ok: true });
    expect(await statusOf(bob)).toBe('ACTIVE');
  });

  it('leaves a key alone that was replaced while the old one was being refused', async () => {
    await service.saveAiKey(alice, ALICE_KEY);
    const r = rig([ALICE_KEY], SECRET, () => service.saveAiKey(alice, BOB_KEY));

    await (await r.resolve(alice))?.extract(PAGE);

    expect(await statusOf(alice)).toBe('ACTIVE');
  });

  it('answers null, not an error, for a key it cannot decrypt or load', async () => {
    await service.saveAiKey(alice, ALICE_KEY);
    const other = rig([], 'b2'.repeat(32));

    expect(await other.resolve(alice)).toBeNull();
    expect(other.events).toEqual(['key_unreadable']);

    vi.spyOn(AiKey, 'findOne').mockImplementation(() => {
      throw new Error('database down');
    });
    expect(await rig().resolve(alice)).toBeNull();
  });
});
