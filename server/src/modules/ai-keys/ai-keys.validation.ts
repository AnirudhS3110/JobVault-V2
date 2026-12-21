import { z } from 'zod';

/**
 * Google does not promise a key format, so only what could never be a key is refused. Google
 * decides the rest. The messages never repeat the value.
 */
export const saveAiKeySchema = z.object({
  apiKey: z
    .string({ error: 'Must be an API key' })
    .trim()
    .min(20, 'Must be an API key')
    .max(300, 'Must be an API key')
    .regex(/^[A-Za-z0-9._-]+$/, 'Must be an API key'),
});
