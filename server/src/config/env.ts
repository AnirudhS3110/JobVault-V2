import 'dotenv/config';
import { z } from 'zod';
import { aiKeySecretField, blockedDomainsField, switchField } from './env-fields.js';

// Optional for the API: without Redis everything works except URL extraction, which answers
// 503. The value can contain a password, so it is never echoed in an error message.
const redisUrl = z.preprocess(
  (value) => (value === '' ? undefined : value),
  z.url({ protocol: /^rediss?$/, error: 'must be a redis:// or rediss:// URL' }).optional(),
);

/** Public Chrome extension ID. Empty turns the extension origin off. */
const extensionIdField = z.preprocess(
  (value) => (value === '' ? null : value),
  z
    .string()
    .regex(/^[a-p]{32}$/, 'must be a 32-character Chrome extension ID')
    .nullable()
    .default('dkbeagedmaoafbmjlfebanbjnopghmdc'),
);

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  CLIENT_URL: z.url().default('http://localhost:5173'),
  MONGODB_URI: z.string().min(1),
  SESSION_SECRET: z.string().min(32, 'SESSION_SECRET must be at least 32 characters'),
  GOOGLE_CLIENT_ID: z.string().min(1),
  GOOGLE_CLIENT_SECRET: z.string().min(1),
  GOOGLE_CALLBACK_URL: z.url().default('http://localhost:5000/api/auth/google/callback'),
  REDIS_URL: redisUrl,
  AI_KEY_ENCRYPTION_SECRET: aiKeySecretField,
  EXTRACTION_BLOCKED_DOMAINS: blockedDomainsField,
  LINKEDIN_EXTRACTION_ENABLED: switchField,
  EXTENSION_ID: extensionIdField,
  EXTRACTION_MAX_ACTIVE_PER_USER: z.coerce.number().int().min(1).max(10).default(2),
  EXTRACTION_MAX_TASKS_PER_USER_PER_DAY: z.coerce.number().int().min(1).max(200).default(50),
});

export type Env = z.infer<typeof envSchema>;

function loadEnv(): Env {
  const result = envSchema.safeParse(process.env);

  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `  - ${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }

  return Object.freeze(result.data);
}

export const env: Env = loadEnv();
