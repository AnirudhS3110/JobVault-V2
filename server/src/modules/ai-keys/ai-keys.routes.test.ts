import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../app.js';
import { loginAgent, registerFakeGoogleStrategy, validClaims } from '../../test/auth.js';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from '../../test/database.js';
import { createSecretBox } from '../../utils/secret-box.js';
import { User } from '../auth/user.model.js';
import { AiKey } from './ai-key.model.js';
import type { KeyCheck } from './ai-keys.service.js';

const SECRET = 'a1'.repeat(32);
const KEY = 'fake-gemini-key-000000001a2b';
const OTHER_KEY = 'fake-gemini-key-000000009z8y';

const checkKey = vi.fn<(apiKey: string) => Promise<KeyCheck>>();
type Agent = Awaited<ReturnType<typeof loginAgent>>;
let app: ReturnType<typeof createApp>;
let appWithoutSecret: ReturnType<typeof createApp>;
let alice: Agent;
let bob: Agent;

const bobClaims = { ...validClaims, sub: 'google-bob', email: 'bob@example.com' };

beforeAll(async () => {
  await startTestDatabase();
  await Promise.all([User.init(), AiKey.init()]);
  app = createApp({ aiKeys: { encryptionSecret: SECRET, checkKey } });
  appWithoutSecret = createApp({ aiKeys: { checkKey } });
  // Last: createApp registers the real strategy each time.
  registerFakeGoogleStrategy();
});
afterAll(stopTestDatabase);
beforeEach(async () => {
  await clearTestDatabase();
  checkKey.mockReset().mockResolvedValue('VALID');
  alice = await loginAgent(app, validClaims);
  bob = await loginAgent(app, bobClaims);
});

describe('signed out', () => {
  it.each(['get', 'post', 'delete'] as const)('%s answers 401', async (method) => {
    const res = await request(app)[method]('/api/ai-key').send({ apiKey: KEY });

    expect(res.status).toBe(401);
    expect(checkKey).not.toHaveBeenCalled();
  });
});

describe('saving a key', () => {
  it('shows only its last four characters', async () => {
    expect((await alice.get('/api/ai-key')).body).toEqual({ success: true, data: { available: true, key: null } });

    const res = await alice.post('/api/ai-key').send({ apiKey: `  ${KEY}\n` });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      success: true,
      data: { available: true, key: { lastFour: '1a2b', status: 'ACTIVE', savedAt: expect.any(String) as string } },
    });
    expect(checkKey).toHaveBeenCalledWith(KEY);
    expect((await alice.get('/api/ai-key')).body).toEqual(res.body);
  });

  it('stores it encrypted, for its owner only', async () => {
    await alice.post('/api/ai-key').send({ apiKey: KEY });

    const user = await User.findOne({ googleId: validClaims.sub });
    const saved = await AiKey.findOne().lean();
    if (!user || !saved) {
      throw new Error('nothing saved');
    }
    expect(saved.userId.toString()).toBe(user.id);
    expect(JSON.stringify(saved)).not.toContain(KEY);
    expect(createSecretBox(SECRET).open(saved, user.id)).toBe(KEY);
  });

  it('replaces the saved key and clears an earlier rejection', async () => {
    await alice.post('/api/ai-key').send({ apiKey: KEY });
    await AiKey.updateOne({}, { status: 'REJECTED' });

    const res = await alice.post('/api/ai-key').send({ apiKey: OTHER_KEY });

    expect(res.body).toMatchObject({ data: { key: { lastFour: '9z8y', status: 'ACTIVE' } } });
    expect(await AiKey.countDocuments()).toBe(1);
  });

  it.each([
    ['REJECTED', 422, 'AI_KEY_REJECTED'],
    ['UNAVAILABLE', 503, 'AI_KEY_CHECK_FAILED'],
  ] as const)('saves nothing when the check says %s, and keeps the key that was there', async (result, status, code) => {
    await alice.post('/api/ai-key').send({ apiKey: KEY });
    checkKey.mockResolvedValue(result);

    const res = await alice.post('/api/ai-key').send({ apiKey: OTHER_KEY });

    expect(res.status).toBe(status);
    expect(res.body).toMatchObject({ error: { code } });
    expect(res.text).not.toContain(OTHER_KEY);
    expect((await AiKey.findOne().lean())?.lastFour).toBe('1a2b');
  });

  it.each([undefined, 42, '', 'too-short', 'has spaces in the middle of it', `${KEY}<script>`, 'k'.repeat(301)])(
    'refuses %s without asking Google or repeating it',
    async (apiKey) => {
      const res = await alice.post('/api/ai-key').send({ apiKey });

      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });
      expect(res.text).not.toContain(KEY);
      expect(checkKey).not.toHaveBeenCalled();
    },
  );
});

describe('ownership', () => {
  it('keeps one user from seeing, replacing or removing the key of another', async () => {
    await alice.post('/api/ai-key').send({ apiKey: KEY });

    expect((await bob.get('/api/ai-key')).body).toMatchObject({ data: { key: null } });
    await bob.post('/api/ai-key').send({ apiKey: OTHER_KEY });
    await bob.delete('/api/ai-key');

    expect((await alice.get('/api/ai-key')).body).toMatchObject({ data: { key: { lastFour: '1a2b' } } });
  });

  it('ignores a user id in the body', async () => {
    const aliceUser = await User.findOne({ googleId: validClaims.sub });
    await bob.post('/api/ai-key').send({ apiKey: KEY, userId: aliceUser?.id as string });

    expect((await alice.get('/api/ai-key')).body).toMatchObject({ data: { key: null } });
  });
});

describe('removing a key', () => {
  it('deletes the record, and succeeds when there is none', async () => {
    await alice.post('/api/ai-key').send({ apiKey: KEY });

    for (let i = 0; i < 2; i += 1) {
      const res = await alice.delete('/api/ai-key');
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ success: true, data: { deleted: true } });
    }
    expect(await AiKey.countDocuments()).toBe(0);
  });
});

describe('without an encryption secret', () => {
  it('says keys are unavailable and saves nothing', async () => {
    const agent = await loginAgent(appWithoutSecret, validClaims);

    expect((await agent.get('/api/ai-key')).body).toEqual({ success: true, data: { available: false, key: null } });
    const res = await agent.post('/api/ai-key').send({ apiKey: KEY });

    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({ error: { code: 'AI_KEYS_UNAVAILABLE' } });
    expect(checkKey).not.toHaveBeenCalled();
    expect(await AiKey.countDocuments()).toBe(0);
  });
});
