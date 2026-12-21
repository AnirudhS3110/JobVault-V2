import { describe, expect, it } from 'vitest';
import { loadWorkerConfig } from './worker-env.js';

const base = { MONGODB_URI: 'mongodb://localhost/x', REDIS_URL: 'redis://localhost:6379' };

describe('loadWorkerConfig', () => {
  it('needs only the database and Redis: no Google, session or CORS variables', () => {
    const config = loadWorkerConfig(base);

    expect(config).toMatchObject({
      mongoUri: base.MONGODB_URI,
      redisUrl: base.REDIS_URL,
      concurrency: 2,
      jobsPerMinute: 10,
      navigationTimeoutMs: 20_000,
      taskTimeoutMs: 60_000,
      extraRestrictedDomains: [],
      ai: null,
      chromeReader: null,
    });
  });

  it('requires MONGODB_URI and REDIS_URL, naming them without echoing any value', () => {
    expect(() => loadWorkerConfig({})).toThrow(/MONGODB_URI[\s\S]*REDIS_URL/);
    expect(() => loadWorkerConfig({ ...base, REDIS_URL: 'http://user:hunter2-secret@localhost' })).toThrow(/REDIS_URL/);
    try {
      loadWorkerConfig({ ...base, REDIS_URL: 'http://user:hunter2-secret@localhost' });
    } catch (error) {
      expect((error as Error).message).not.toContain('hunter2-secret');
    }
  });

  it('treats empty values as unset', () => {
    expect(loadWorkerConfig({ ...base, EXTRACTION_CONCURRENCY: '', EXTRACTION_BLOCKED_DOMAINS: '' }).concurrency).toBe(2);
  });

  it.each([['EXTRACTION_CONCURRENCY', '0'], ['EXTRACTION_CONCURRENCY', '9'], ['EXTRACTION_JOBS_PER_MINUTE', '0'], ['EXTRACTION_JOBS_PER_MINUTE', '601'], ['EXTRACTION_NAV_TIMEOUT_MS', '10'], ['EXTRACTION_TASK_TIMEOUT_MS', 'abc']])(
    'rejects %s=%s',
    (name, value) => {
      expect(() => loadWorkerConfig({ ...base, [name]: value })).toThrow(new RegExp(name));
    },
  );

  it('reads how many extractions may start per minute', () => {
    expect(loadWorkerConfig({ ...base, EXTRACTION_JOBS_PER_MINUTE: '60' }).jobsPerMinute).toBe(60);
  });

  it('defaults the embedding model directory and reads an override', () => {
    expect(loadWorkerConfig(base).embeddingModelDir).toBe('./.models');
    expect(loadWorkerConfig({ ...base, EMBEDDING_MODEL_DIR: '' }).embeddingModelDir).toBe('./.models');
    expect(loadWorkerConfig({ ...base, EMBEDDING_MODEL_DIR: 'D:/models' }).embeddingModelDir).toBe('D:/models');
  });

  it('adds the configured blocked domains', () => {
    expect(loadWorkerConfig({ ...base, EXTRACTION_BLOCKED_DOMAINS: 'a.example, B.example' }).extraRestrictedDomains).toEqual([
      'a.example',
      'b.example',
    ]);
  });

  it('loads the AI settings: secret and models in order', () => {
    const secret = 'a1'.repeat(32);
    const config = loadWorkerConfig({
      ...base,
      AI_KEY_ENCRYPTION_SECRET: secret,
      GEMINI_MODEL_PRIMARY: 'primary',
      GEMINI_MODEL_FALLBACK: 'fallback',
    });

    expect(config.ai).toEqual({ encryptionSecret: secret, models: ['primary', 'fallback'] });
  });

  it('ignores a GEMINI_API_KEY: only the users\' own keys are used', () => {
    const config = loadWorkerConfig({ ...base, GEMINI_API_KEY: 'k-1234567890-real', GEMINI_MODEL_PRIMARY: 'm' });

    expect(config.ai).toBeNull();
    expect(JSON.stringify(config)).not.toContain('k-1234567890-real');
  });

  it('fails startup for a secret without a primary model, or a malformed secret, without echoing it', () => {
    expect(() => loadWorkerConfig({ ...base, AI_KEY_ENCRYPTION_SECRET: 'a1'.repeat(32) })).toThrow(/GEMINI_MODEL_PRIMARY/);
    const malformed = () => loadWorkerConfig({ ...base, AI_KEY_ENCRYPTION_SECRET: 'my-short-secret', GEMINI_MODEL_PRIMARY: 'm' });
    expect(malformed).toThrow(/AI_KEY_ENCRYPTION_SECRET/);
    expect(malformed).not.toThrow(/my-short-secret/);
  });
});

describe('chrome reader settings', () => {
  it('is off by default', () => {
    expect(loadWorkerConfig(base).chromeReader).toBeNull();
  });

  it('turns on with CHROME_READER_ENABLED and leaves LinkedIn off unless told otherwise', () => {
    const on = { ...base, CHROME_READER_ENABLED: 'true' };

    expect(loadWorkerConfig(on).chromeReader).toEqual({ linkedIn: false });
    expect(loadWorkerConfig({ ...on, LINKEDIN_EXTRACTION_ENABLED: 'true' }).chromeReader?.linkedIn).toBe(true);
  });

  it('refuses LinkedIn without the chrome reader, and a switch that is neither true nor false', () => {
    expect(() => loadWorkerConfig({ ...base, LINKEDIN_EXTRACTION_ENABLED: 'true' })).toThrow(/needs CHROME_READER_ENABLED/);
    expect(() => loadWorkerConfig({ ...base, CHROME_READER_ENABLED: 'yes' })).toThrow(/CHROME_READER_ENABLED/);
  });
});

describe('Crawl4AI backup settings', () => {
  const token = 'a'.repeat(32);
  const on = { ...base, CHROME_READER_ENABLED: 'true', CRAWL4AI_ENABLED: 'true', CRAWL4AI_API_TOKEN: token };

  it('is off by default, whatever else is set', () => {
    expect(loadWorkerConfig(base).crawl4ai).toBeNull();
    expect(loadWorkerConfig({ ...base, CHROME_READER_ENABLED: 'true', CRAWL4AI_API_TOKEN: 'short' }).crawl4ai).toBeNull();
  });

  it('uses the local container', () => {
    expect(loadWorkerConfig(on).crawl4ai).toEqual({ url: 'http://127.0.0.1:11235', token, timeoutMs: 45_000 });
  });

  it('is only a backup: it needs the chrome reader', () => {
    expect(() => loadWorkerConfig({ ...on, CHROME_READER_ENABLED: 'false' })).toThrow(/CRAWL4AI_ENABLED: is only the backup.*CHROME_READER_ENABLED=true/);
  });

  it.each([
    ['a missing token', { CRAWL4AI_API_TOKEN: '' }, /CRAWL4AI_API_TOKEN/],
    ['a short token', { CRAWL4AI_API_TOKEN: 'my-short-token' }, /at least 32/],
    ['the placeholder', { CRAWL4AI_API_TOKEN: 'replace-with-a-long-random-token-of-at-least-32-characters' }, /placeholder/],
    ['a bad URL', { CRAWL4AI_URL: 'ftp://x' }, /CRAWL4AI_URL/],
  ])('fails startup for %s, without echoing the token', (_name, extra, message) => {
    const load = () => loadWorkerConfig({ ...on, ...extra });

    expect(load).toThrow(message);
    expect(load).not.toThrow(/my-short-token/);
  });
});
