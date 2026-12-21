import { z } from 'zod';
import { JOB_TYPES } from './job-preferences.model.js';

export const MAX_ROLES = 10;
export const MAX_ROLE_LENGTH = 80;
export const MAX_SKILLS = 50;
export const MAX_SKILL_LENGTH = 50;
export const MAX_LOCATIONS = 10;
export const MAX_LOCATION_LENGTH = 80;
export const MAX_SUMMARY_LENGTH = 2000;
export const MIN_EXPERIENCE_YEARS = 0;
export const MAX_EXPERIENCE_YEARS = 50;

function dedupeCaseInsensitive(values: string[]): string[] {
  const seen = new Set<string>();
  return values.filter((value) => {
    const key = value.toLowerCase();
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

function textList(maxItems: number, maxLength: number) {
  return z
    .array(z.string().trim().min(1).max(maxLength))
    .max(maxItems)
    .transform(dedupeCaseInsensitive);
}

/** At most one decimal place, tolerating binary floating-point representation error. */
function hasAtMostOneDecimal(value: number): boolean {
  const scaled = value * 10;
  return Math.abs(scaled - Math.round(scaled)) < 1e-9;
}

const experienceYearsField = z
  .number()
  .min(MIN_EXPERIENCE_YEARS)
  .max(MAX_EXPERIENCE_YEARS)
  .refine(hasAtMostOneDecimal, 'Must have at most one decimal place')
  .nullable()
  .default(null);

const summaryField = z
  .string()
  .trim()
  .max(MAX_SUMMARY_LENGTH)
  .nullable()
  .transform((value) => (value === '' ? null : value))
  .default(null);

const jobTypesField = z
  .array(z.enum(JOB_TYPES))
  .transform((values) => [...new Set(values)])
  .default([]);

/** Missing fields are saved as empty, unknown fields are ignored. */
export const saveJobPreferencesSchema = z
  .object({
    roles: textList(MAX_ROLES, MAX_ROLE_LENGTH).default([]),
    skills: textList(MAX_SKILLS, MAX_SKILL_LENGTH).default([]),
    experienceYears: experienceYearsField,
    summary: summaryField,
    locations: textList(MAX_LOCATIONS, MAX_LOCATION_LENGTH).default([]),
    jobTypes: jobTypesField,
  })
  .superRefine((input, ctx) => {
    if (input.roles.length === 0 && input.skills.length === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['roles'],
        message: 'Add at least one role or skill',
      });
    }
  });

export type SaveJobPreferencesInput = z.infer<typeof saveJobPreferencesSchema>;
