import { z } from 'zod'

// Same idea as server/src/config/env.ts: validate once, fail loudly with the variable name.
// Every VITE_ variable ends up in the browser bundle, so nothing secret belongs here.
const envSchema = z.object({
  VITE_API_BASE_URL: z
    .string()
    .trim()
    .transform((value) => (value === '' ? '/api' : value.replace(/\/+$/, '')))
    .refine(
      (value) => /^\/(?!\/)/.test(value) || /^https?:\/\/[^\s/]+/.test(value),
      'must be a path starting with a single "/" (for example /api) or an http(s) URL',
    )
    .default('/api'),
  // The public website (landing/). Signing out goes there; without it, to /login.
  VITE_WEBSITE_URL: z
    .string()
    .trim()
    .refine((value) => value === '' || /^https?:\/\/[^\s/]+/.test(value), 'must be an http(s) URL')
    .transform((value) => (value === '' ? null : value))
    .nullable()
    .default(null),
})

export interface AppEnv {
  apiBaseUrl: string
  websiteUrl: string | null
}

export function parseEnv(raw: Record<string, unknown>): AppEnv {
  const result = envSchema.safeParse(raw)
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ')
    throw new Error(`Invalid frontend environment configuration. ${problems}`)
  }
  return { apiBaseUrl: result.data.VITE_API_BASE_URL, websiteUrl: result.data.VITE_WEBSITE_URL }
}

export const env: AppEnv = Object.freeze(parseEnv(import.meta.env))
