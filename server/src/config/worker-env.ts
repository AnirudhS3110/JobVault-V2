import { z } from 'zod';
import { loadGeminiModels } from '../modules/ai/gemini.config.js';
import { DEFAULT_EMBEDDING_MODEL_DIR } from '../modules/embeddings/embedding.config.js';
import { aiKeySecretField, blockedDomainsField, switchField } from './env-fields.js';

/**
 * Settings for the extraction worker process. It reads only what it needs: no Google sign-in,
 * session or CORS variables, so the worker can run on a host that never holds them.
 */
const CRAWL4AI_TOKEN_PLACEHOLDER = 'replace-with-a-long-random-token-of-at-least-32-characters';

const workerEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  MONGODB_URI: z.string().min(1),
  REDIS_URL: z.url({ protocol: /^rediss?$/, error: 'must be a redis:// or rediss:// URL' }),
  AI_KEY_ENCRYPTION_SECRET: aiKeySecretField,
  EXTRACTION_BLOCKED_DOMAINS: blockedDomainsField,
  EXTRACTION_CONCURRENCY: z.coerce.number().int().min(1).max(4).default(2),
  EXTRACTION_JOBS_PER_MINUTE: z.coerce.number().int().min(1).max(600).default(10),
  EXTRACTION_NAV_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60_000).default(20_000),
  EXTRACTION_TASK_TIMEOUT_MS: z.coerce.number().int().min(5000).max(180_000).default(60_000),
  CHROME_READER_ENABLED: switchField,
  LINKEDIN_EXTRACTION_ENABLED: switchField,
  CRAWL4AI_ENABLED: switchField,
  CRAWL4AI_URL: z.url({ protocol: /^https?$/, error: 'must be an http(s) URL' }).default('http://127.0.0.1:11235'),
  CRAWL4AI_API_TOKEN: z.string().optional(),
  CRAWL4AI_TIMEOUT_MS: z.coerce.number().int().min(10_000).max(60_000).default(45_000),
  EMBEDDING_MODEL_DIR: z.string().min(1).default(DEFAULT_EMBEDDING_MODEL_DIR),
}).superRefine((env, ctx) => {
  const reject = (name: string, message: string): void => ctx.addIssue({ code: 'custom', path: [name], message });
  if (env.LINKEDIN_EXTRACTION_ENABLED && !env.CHROME_READER_ENABLED) {
    reject('LINKEDIN_EXTRACTION_ENABLED', 'needs CHROME_READER_ENABLED=true');
  }
  if (!env.CRAWL4AI_ENABLED) {
    return;
  }
  if (!env.CHROME_READER_ENABLED) {
    reject('CRAWL4AI_ENABLED', 'is only the backup of the Chrome reader and needs CHROME_READER_ENABLED=true');
  }
  const token = env.CRAWL4AI_API_TOKEN ?? '';
  if (token === CRAWL4AI_TOKEN_PLACEHOLDER) {
    reject('CRAWL4AI_API_TOKEN', 'still holds the placeholder');
  } else if (token.length < 32) {
    reject('CRAWL4AI_API_TOKEN', 'must be at least 32 characters when CRAWL4AI_ENABLED=true');
  }
});

export interface Crawl4aiConfig {
  url: string;
  token: string;
  timeoutMs: number;
}

export interface AiConfig {
  /** Decrypts the users' own Gemini keys; the same value as on the API. */
  encryptionSecret: string;
  /** Primary first, then the fallback if one is configured. */
  models: string[];
}

export interface WorkerConfig {
  nodeEnv: 'development' | 'production' | 'test';
  mongoUri: string;
  redisUrl: string;
  extraRestrictedDomains: string[];
  concurrency: number;
  /** Extractions that may start per minute, shared by every worker on the queue. */
  jobsPerMinute: number;
  navigationTimeoutMs: number;
  taskTimeoutMs: number;
  /** Null when AI help is not configured. */
  ai: AiConfig | null;
  /** Null when the chrome reader is off; the polite reader is used then. */
  chromeReader: { linkedIn: boolean } | null;
  /** The backup of the chrome reader. Null when it is off. */
  crawl4ai: Crawl4aiConfig | null;
  /** Directory holding the pinned embedding model files. */
  embeddingModelDir: string;
}

/** Throws one error naming every invalid variable (never its value). */
export function loadWorkerConfig(source: Record<string, string | undefined>): WorkerConfig {
  // An empty value in .env means "use the default".
  const cleaned = Object.fromEntries(Object.entries(source).filter(([, value]) => value !== ''));
  const result = workerEnvSchema.safeParse(cleaned);
  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `  - ${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid worker configuration:\n${issues}`);
  }

  const env = result.data;
  const models = loadGeminiModels(source);
  if (env.AI_KEY_ENCRYPTION_SECRET && models.length === 0) {
    throw new Error('Invalid worker configuration:\n  - GEMINI_MODEL_PRIMARY: required when AI_KEY_ENCRYPTION_SECRET is set');
  }
  return {
    nodeEnv: env.NODE_ENV,
    mongoUri: env.MONGODB_URI,
    redisUrl: env.REDIS_URL,
    extraRestrictedDomains: env.EXTRACTION_BLOCKED_DOMAINS,
    concurrency: env.EXTRACTION_CONCURRENCY,
    jobsPerMinute: env.EXTRACTION_JOBS_PER_MINUTE,
    navigationTimeoutMs: env.EXTRACTION_NAV_TIMEOUT_MS,
    taskTimeoutMs: env.EXTRACTION_TASK_TIMEOUT_MS,
    ai: env.AI_KEY_ENCRYPTION_SECRET ? { encryptionSecret: env.AI_KEY_ENCRYPTION_SECRET, models } : null,
    chromeReader: env.CHROME_READER_ENABLED ? { linkedIn: env.LINKEDIN_EXTRACTION_ENABLED } : null,
    crawl4ai:
      env.CRAWL4AI_ENABLED && env.CRAWL4AI_API_TOKEN
        ? { url: env.CRAWL4AI_URL, token: env.CRAWL4AI_API_TOKEN, timeoutMs: env.CRAWL4AI_TIMEOUT_MS }
        : null,
    embeddingModelDir: env.EMBEDDING_MODEL_DIR,
  };
}
