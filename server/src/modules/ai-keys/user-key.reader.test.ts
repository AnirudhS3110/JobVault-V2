import mongoose from 'mongoose';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from '../../test/database.js';
import { AiKey } from './ai-key.model.js';
import { createAiKeysService } from './ai-keys.service.js';
import { createUserKeyReader, type UserKeyEvent } from './user-key.reader.js';

const SECRET = 'a1'.repeat(32);
const service = createAiKeysService({ encryptionSecret: SECRET, checkKey: () => Promise.resolve('VALID') });
const alice = new mongoose.Types.ObjectId().toString();
const ALICE_KEY = 'fake-gemini-key-of-alice';
const NEW_KEY = 'fake-gemini-key-of-alice-new';

function reader(secret = SECRET) {
  const events: UserKeyEvent[] = [];
  const read = createUserKeyReader({
    encryptionSecret: secret,
    onEvent: (event) => events.push(event),
  });
  return { read, events };
}

beforeAll(async () => {
  await startTestDatabase();
  await AiKey.init();
});
afterAll(stopTestDatabase);
beforeEach(clearTestDatabase);
afterEach(() => {
  vi.restoreAllMocks();
});

describe('createUserKeyReader', () => {
  it('returns null when the user has no key', async () => {
    const r = reader();

    expect(await r.read(alice)).toBeNull();
    expect(r.events).toEqual([]);
  });

  it('returns null for a rejected key', async () => {
    await service.saveAiKey(alice, ALICE_KEY);
    await AiKey.updateOne({ userId: alice }, { $set: { status: 'REJECTED' } });
    const r = reader();

    expect(await r.read(alice)).toBeNull();
    expect(r.events).toEqual([]);
  });

  it('returns the decrypted active key', async () => {
    await service.saveAiKey(alice, ALICE_KEY);
    const r = reader();

    expect((await r.read(alice))?.apiKey).toBe(ALICE_KEY);
    expect(r.events).toEqual([]);
  });

  it('answers null with key_unreadable when the key cannot be decrypted or loaded', async () => {
    await service.saveAiKey(alice, ALICE_KEY);

    const wrongSecret = reader('b2'.repeat(32));
    expect(await wrongSecret.read(alice)).toBeNull();
    expect(wrongSecret.events).toEqual(['key_unreadable']);

    vi.spyOn(AiKey, 'findOne').mockImplementation(() => {
      throw new Error('database down');
    });
    const databaseDown = reader();
    expect(await databaseDown.read(alice)).toBeNull();
    expect(databaseDown.events).toEqual(['key_unreadable']);
  });

  it('marks the key rejected and emits key_rejected', async () => {
    await service.saveAiKey(alice, ALICE_KEY);
    const r = reader();
    const access = await r.read(alice);

    await access?.markRejected();

    expect((await service.getAiKey(alice)).key?.status).toBe('REJECTED');
    expect(r.events).toEqual(['key_rejected']);
  });

  it('leaves a key alone that was replaced before markRejected runs', async () => {
    await service.saveAiKey(alice, ALICE_KEY);
    const r = reader();
    const access = await r.read(alice);
    await service.saveAiKey(alice, NEW_KEY);

    await access?.markRejected();

    expect((await service.getAiKey(alice)).key?.status).toBe('ACTIVE');
    expect((await r.read(alice))?.apiKey).toBe(NEW_KEY);
    expect(r.events).toEqual(['key_rejected']);
  });

  it('emits status_not_saved and does not throw when marking fails', async () => {
    await service.saveAiKey(alice, ALICE_KEY);
    const r = reader();
    const access = await r.read(alice);
    vi.spyOn(AiKey, 'updateOne').mockRejectedValueOnce(new Error('database down'));

    await expect(access?.markRejected()).resolves.toBeUndefined();

    expect(r.events).toEqual(['key_rejected', 'status_not_saved']);
  });
});
