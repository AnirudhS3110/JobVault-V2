import { z } from 'zod';
import { parseRestrictedDomainList } from '../modules/extraction/url-guard.js';

/** An on/off switch that is off unless it says `true`. Any other text is an error, not "off". */
export const switchField = z.preprocess(
  (value) => (value === '' ? undefined : value),
  z
    .enum(['true', 'false'], { error: 'must be true or false' })
    .default('false')
    .transform((value) => value === 'true'),
);

/**
 * Encrypts the users' own Gemini API keys. The API and the worker need the same value. Optional:
 * without it nobody can save a key and AI help is off. The error never contains the value.
 */
export const aiKeySecretField = z.preprocess(
  (value) => (value === '' ? undefined : value),
  z
    .string()
    .regex(/^[0-9a-f]{64}$/i, 'must be 64 hexadecimal characters')
    .optional(),
);

/**
 * Extra domains that are never extracted. They are added to the built-in list (LinkedIn and its
 * short-link domain) and win over every other setting, including LINKEDIN_EXTRACTION_ENABLED.
 */
export const blockedDomainsField = z
  .string()
  .default('')
  .transform((value, ctx) => {
    try {
      return parseRestrictedDomainList(value);
    } catch {
      ctx.addIssue({ code: 'custom', message: 'must be a comma-separated list of domain names' });
      return z.NEVER;
    }
  });
