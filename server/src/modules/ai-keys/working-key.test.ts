import mongoose from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { saveTestKey, TEST_ENCRYPTION_SECRET } from '../../test/ai-key.js';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from '../../test/database.js';
import { AiKey } from './ai-key.model.js';
import { createWorkingKeyCheck } from './working-key.js';

const alice = new mongoose.Types.ObjectId().toString();
const bob = new mongoose.Types.ObjectId().toString();

beforeAll(async () => {
  await startTestDatabase();
  await AiKey.init();
});
afterAll(stopTestDatabase);
beforeEach(clearTestDatabase);

describe('createWorkingKeyCheck', () => {
  const hasWorkingKey = createWorkingKeyCheck(TEST_ENCRYPTION_SECRET);

  it('is true for a saved key, and only for its owner', async () => {
    await saveTestKey(alice);

    expect(await hasWorkingKey(alice)).toBe(true);
    expect(await hasWorkingKey(bob)).toBe(false);
  });

  it('is false for a key that Google refused', async () => {
    await saveTestKey(alice, 'REJECTED');

    expect(await hasWorkingKey(alice)).toBe(false);
  });

  it('is false for a key that this server cannot decrypt', async () => {
    await saveTestKey(alice);

    expect(await createWorkingKeyCheck('b2'.repeat(32))(alice)).toBe(false);
  });

  it('is false without an encryption secret', async () => {
    await saveTestKey(alice);

    expect(await createWorkingKeyCheck(null)(alice)).toBe(false);
  });
});
