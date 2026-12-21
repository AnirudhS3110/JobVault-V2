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

  it('fails startup with the replacement message when CRAWL4AI_ENABLED is still true and CHROME_READER_ENABLED is not set', () => {
    const message = 'CRAWL4AI_ENABLED: was replaced by CHROME_READER_ENABLED (docs/DECISIONS.md Y9)';

    expect(() => loadWorkerConfig({ ...base, CRAWL4AI_ENABLED: 'true' })).toThrow(message);
    expect(() => loadWorkerConfig({ ...base, CRAWL4AI_ENABLED: 'true', CHROME_READER_ENABLED: '' })).toThrow(message);
    expect(loadWorkerConfig({ ...base, CRAWL4AI_ENABLED: 'true', CHROME_READER_ENABLED: 'false' }).chromeReader).toBeNull();
    expect(loadWorkerConfig({ ...base, CRAWL4AI_ENABLED: 'true', CHROME_READER_ENABLED: 'true' }).chromeReader).toEqual({
      linkedIn: false,
    });
  });
});
