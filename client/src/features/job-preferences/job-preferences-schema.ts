import { z } from 'zod'
import { JOB_TYPES, type JobPreferences, type JobPreferencesInput } from '@/features/job-preferences/job-preferences-api'
import {
  LOCATION_DUPLICATE,
  LOCATION_TOO_LONG,
  LOCATION_TOO_MANY,
  NO_ROLE_OR_SKILL,
  ROLE_DUPLICATE,
  ROLE_TOO_LONG,
  ROLE_TOO_MANY,
  SKILL_DUPLICATE,
  SKILL_TOO_LONG,
  SKILL_TOO_MANY,
  SUMMARY_TOO_LONG,
  YEARS_INVALID,
} from '@/features/job-preferences/job-preferences-copy'
import { JOB_PREFERENCES_LIMITS } from '@/features/job-preferences/job-preferences-limits'

const tagList = (maxItems: number, maxLength: number, tooMany: string, tooLong: string) =>
  z
    .array(
      z
        .string()
        .trim()
        .min(1, tooLong)
        .max(maxLength, tooLong),
    )
    .max(maxItems, tooMany)

const yearsPattern = /^\d+(?:\.\d)?$/

const experienceYearsSchema = z
  .string()
  .trim()
  .refine((value) => {
    if (value === '') return true
    if (!yearsPattern.test(value)) return false
    const years = Number(value)
    return years >= JOB_PREFERENCES_LIMITS.experienceMin && years <= JOB_PREFERENCES_LIMITS.experienceMax
  }, YEARS_INVALID)

/** The form's fields: every list is a tag list, the years are text so an empty box means null, and the rest is text. */
export const jobPreferencesFormSchema = z
  .object({
    roles: tagList(JOB_PREFERENCES_LIMITS.roles, JOB_PREFERENCES_LIMITS.role, ROLE_TOO_MANY, ROLE_TOO_LONG),
    skills: tagList(JOB_PREFERENCES_LIMITS.skills, JOB_PREFERENCES_LIMITS.skill, SKILL_TOO_MANY, SKILL_TOO_LONG),
    experienceYears: experienceYearsSchema,
    summary: z.string().trim().max(JOB_PREFERENCES_LIMITS.summary, SUMMARY_TOO_LONG),
    locations: tagList(JOB_PREFERENCES_LIMITS.locations, JOB_PREFERENCES_LIMITS.location, LOCATION_TOO_MANY, LOCATION_TOO_LONG),
    jobTypes: z.array(z.enum(JOB_TYPES)),
  })
  .refine((values) => values.roles.length > 0 || values.skills.length > 0, {
    path: ['roles'],
    message: NO_ROLE_OR_SKILL,
    // Also when another field is wrong, so every problem shows at once.
    when: () => true,
  })

export type JobPreferencesFormInput = z.input<typeof jobPreferencesFormSchema>
export type JobPreferencesFormValues = z.output<typeof jobPreferencesFormSchema>

export function emptyJobPreferencesFormValues(): JobPreferencesFormValues {
  return { roles: [], skills: [], experienceYears: '', summary: '', locations: [], jobTypes: [] }
}

/** The form's starting values for preferences the server returned. */
export function toJobPreferencesFormValues(preferences: JobPreferences | null | undefined): JobPreferencesFormValues {
  if (!preferences) return emptyJobPreferencesFormValues()
  return {
    roles: [...preferences.roles],
    skills: [...preferences.skills],
    experienceYears: preferences.experienceYears === null ? '' : String(preferences.experienceYears),
    summary: preferences.summary ?? '',
    locations: [...preferences.locations],
    jobTypes: [...preferences.jobTypes],
  }
}

/** The body `POST /api/job-preferences` takes: trimmed text, an empty optional field as null. */
export function toJobPreferencesInput(values: JobPreferencesFormValues): JobPreferencesInput {
  const experienceYears = values.experienceYears.trim()
  const summary = values.summary.trim()
  return {
    roles: values.roles.map((role) => role.trim()),
    skills: values.skills.map((skill) => skill.trim()),
    experienceYears: experienceYears === '' ? null : Number(experienceYears),
    summary: summary === '' ? null : summary,
    locations: values.locations.map((location) => location.trim()),
    jobTypes: [...values.jobTypes],
  }
}

// Re-exported so callers building the tag inputs get the same messages as the schema.
export const TAG_MESSAGES = {
  roles: { duplicate: ROLE_DUPLICATE, tooLong: ROLE_TOO_LONG, tooMany: ROLE_TOO_MANY },
  skills: { duplicate: SKILL_DUPLICATE, tooLong: SKILL_TOO_LONG, tooMany: SKILL_TOO_MANY },
  locations: { duplicate: LOCATION_DUPLICATE, tooLong: LOCATION_TOO_LONG, tooMany: LOCATION_TOO_MANY },
} as const
