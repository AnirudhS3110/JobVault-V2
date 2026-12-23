import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Env } from './env.js';

// env.ts validates process.env when first imported, so each case sets the variables and then
// imports a fresh copy of the module.
async function loadEnv(): Promise<Env> {
  vi.resetModules();
  const module = await import('./env.js');
  return module.env;
}

beforeEach(() => {
  vi.unstubAllEnvs();
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe('REDIS_URL', () => {
  it('is optional: the API starts without Redis configured', async () => {
    vi.stubEnv('REDIS_URL', '');

    const env = await loadEnv();

    expect(env.REDIS_URL).toBeUndefined();
  });

  it.each(['redis://localhost:6379', 'rediss://redis.example.com:6380'])('accepts %s', async (url) => {
    vi.stubEnv('REDIS_URL', url);

    const env = await loadEnv();

    expect(env.REDIS_URL).toBe(url);
  });

  it.each(['http://localhost:6379', 'not a url', 'localhost:6379'])('rejects %s', async (url) => {
    vi.stubEnv('REDIS_URL', url);

    await expect(loadEnv()).rejects.toThrow(/REDIS_URL/);
  });

  it('does not put the value in the error message, because a Redis URL can hold a password', async () => {
    vi.stubEnv('REDIS_URL', 'http://user:hunter2-secret@localhost:6379');

    const error = await loadEnv().then(
      () => null,
      (err: unknown) => err,
    );

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toMatch(/REDIS_URL/);
    expect((error as Error).message).not.toContain('hunter2-secret');
  });
});

describe('extraction settings', () => {
  it('falls back to the defaults when the variables are unset', async () => {
    vi.stubEnv('EXTRACTION_BLOCKED_DOMAINS', undefined);
    vi.stubEnv('EXTRACTION_MAX_ACTIVE_PER_USER', undefined);
    vi.stubEnv('EXTRACTION_MAX_TASKS_PER_USER_PER_DAY', undefined);

    const env = await loadEnv();

    expect(env.EXTRACTION_BLOCKED_DOMAINS).toEqual([]);
    expect(env.EXTRACTION_MAX_ACTIVE_PER_USER).toBe(2);
    expect(env.EXTRACTION_MAX_TASKS_PER_USER_PER_DAY).toBe(50);
  });

  it('parses and normalizes the extra blocked domains', async () => {
    vi.stubEnv('EXTRACTION_BLOCKED_DOMAINS', 'Example.com, *.jobs.test ,other.org.');

    const env = await loadEnv();

    expect(env.EXTRACTION_BLOCKED_DOMAINS).toEqual(['example.com', 'jobs.test', 'other.org']);
  });

  it('rejects an invalid domain list at startup', async () => {
    vi.stubEnv('EXTRACTION_BLOCKED_DOMAINS', 'good.com, not a domain');

    await expect(loadEnv()).rejects.toThrow(/EXTRACTION_BLOCKED_DOMAINS/);
  });

  it.each(['0', '11', 'abc'])('rejects an invalid active-task limit of %s', async (value) => {
    vi.stubEnv('EXTRACTION_MAX_ACTIVE_PER_USER', value);

    await expect(loadEnv()).rejects.toThrow(/EXTRACTION_MAX_ACTIVE_PER_USER/);
  });
});

describe('LINKEDIN_EXTRACTION_ENABLED', () => {
  it.each([['', false], ['false', false], ['true', true]])('reads %j as %s', async (value, expected) => {
    vi.stubEnv('LINKEDIN_EXTRACTION_ENABLED', value);

    expect((await loadEnv()).LINKEDIN_EXTRACTION_ENABLED).toBe(expected);
  });
});

describe('EXTENSION_ID', () => {
  const DEFAULT_EXTENSION_ID = 'dkbeagedmaoafbmjlfebanbjnopghmdc';

  it('defaults to the JobVault extension ID when unset', async () => {
    vi.stubEnv('EXTENSION_ID', undefined);

    expect((await loadEnv()).EXTENSION_ID).toBe(DEFAULT_EXTENSION_ID);
  });

  it('is null when empty, turning the extension origin off', async () => {
    vi.stubEnv('EXTENSION_ID', '');

    expect((await loadEnv()).EXTENSION_ID).toBeNull();
  });

  it('accepts 32 letters from a to p', async () => {
    vi.stubEnv('EXTENSION_ID', 'a'.repeat(32));

    expect((await loadEnv()).EXTENSION_ID).toBe('a'.repeat(32));
  });

  it.each(['a'.repeat(31), 'a'.repeat(33), 'a'.repeat(31) + 'q', 'A'.repeat(32), '0'.repeat(32)])(
    'rejects %j',
    async (value) => {
      vi.stubEnv('EXTENSION_ID', value);

      await expect(loadEnv()).rejects.toThrow(/EXTENSION_ID/);
    },
  );
});

describe('AI_KEY_ENCRYPTION_SECRET', () => {
  it('is optional', async () => {
    vi.stubEnv('AI_KEY_ENCRYPTION_SECRET', '');

    expect((await loadEnv()).AI_KEY_ENCRYPTION_SECRET).toBeUndefined();
  });

  it('must be 64 hexadecimal characters, and is never echoed', async () => {
    vi.stubEnv('AI_KEY_ENCRYPTION_SECRET', 'a1'.repeat(32));
    expect((await loadEnv()).AI_KEY_ENCRYPTION_SECRET).toBe('a1'.repeat(32));

    vi.stubEnv('AI_KEY_ENCRYPTION_SECRET', 'my-short-secret');
    await expect(loadEnv()).rejects.toThrow(/AI_KEY_ENCRYPTION_SECRET/);
    await expect(loadEnv()).rejects.not.toThrow(/my-short-secret/);
  });
});
