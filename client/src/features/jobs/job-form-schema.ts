import { z } from 'zod'
import {
  COMMUNITIES_REQUIRED,
  COMMUNITIES_TOO_MANY,
  DATE_INVALID,
  EMAIL_INVALID,
  emailTooLong,
  FIELD_LABELS,
  PHONE_INVALID,
  phoneTooLong,
  requiredMessage,
  skillTooLong,
  tooLongMessage,
  tooManyEmails,
  tooManyPhones,
  tooManySkills,
  URL_INVALID,
  VISIBILITY_REQUIRED,
} from '@/features/jobs/job-form-copy'
import { JOB_DEPARTMENT_CODES } from '@/features/jobs/job-departments'
import { JOB_LIMITS } from '@/features/jobs/job-limits'
import { isCalendarDate } from '@/lib/calendar-date'
import { VISIBILITIES } from '@/types/visibility'

/** The server's URL rule: http or https, parseable, no embedded credentials (docs/API.md "Jobs"). */
export function isPlainHttpUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.username === '' && url.password === ''
  } catch {
    return false
  }
}

const requiredText = (label: string, max: number) =>
  z.string().trim().min(1, requiredMessage(label)).max(max, tooLongMessage(label, max))
const optionalText = (label: string, max: number) => z.string().trim().max(max, tooLongMessage(label, max))

const CONTACT_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function normalizeContactEmail(value: string): string {
  return value.trim().toLowerCase()
}

export function isValidContactEmail(value: string): boolean {
  return CONTACT_EMAIL_PATTERN.test(value)
}

export function normalizeContactPhone(value: string): string {
  return value.trim().replace(/\s+/g, ' ')
}

/** The digits of a phone number, used to compare numbers written with different separators. */
export function contactPhoneDigits(value: string): string {
  return value.replace(/\D/g, '')
}

export function isValidContactPhone(value: string): boolean {
  if (!/^[0-9 +().-]+$/.test(value)) return false
  if (value.includes('+') && (!value.startsWith('+') || value.indexOf('+', 1) !== -1)) return false
  const digits = contactPhoneDigits(value)
  return digits.length >= 7 && digits.length <= 15
}

const contactEmailSchema = z
  .string()
  .transform(normalizeContactEmail)
  .refine((value) => value.length <= JOB_LIMITS.contactEmail, emailTooLong)
  .refine((value) => value.length > 0 && isValidContactEmail(value), EMAIL_INVALID)

const contactPhoneSchema = z
  .string()
  .transform(normalizeContactPhone)
  .refine((value) => value.length <= JOB_LIMITS.contactPhone, phoneTooLong)
  .refine(isValidContactPhone, PHONE_INVALID)

/**
 * What the form edits. Every field is text (an empty box is `''`, sent as `null`) except the skills list and
 * the visibility. `visibility` is `''` until the person chooses: a new job never gets a silent default.
 */
export const jobFormSchema = z
  .object({
    title: requiredText(FIELD_LABELS.title, JOB_LIMITS.title),
    company: requiredText(FIELD_LABELS.company, JOB_LIMITS.company),
    department: z.union([z.literal(''), z.enum(JOB_DEPARTMENT_CODES)]),
    sourceUrl: requiredText(FIELD_LABELS.sourceUrl, JOB_LIMITS.url).refine(isPlainHttpUrl, URL_INVALID),
    applicationUrl: optionalText(FIELD_LABELS.applicationUrl, JOB_LIMITS.url).refine(
      (value) => value === '' || isPlainHttpUrl(value),
      URL_INVALID,
    ),
    location: optionalText(FIELD_LABELS.location, JOB_LIMITS.location),
    employmentType: optionalText(FIELD_LABELS.employmentType, JOB_LIMITS.employmentType),
    experience: optionalText(FIELD_LABELS.experience, JOB_LIMITS.experience),
    salary: optionalText(FIELD_LABELS.salary, JOB_LIMITS.salary),
    internshipDuration: optionalText(FIELD_LABELS.internshipDuration, JOB_LIMITS.internshipDuration),
    closingDate: z.string().refine((value) => value === '' || isCalendarDate(value), DATE_INVALID),
    skills: z
      .array(z.string().trim().min(1, skillTooLong).max(JOB_LIMITS.skill, skillTooLong))
      .max(JOB_LIMITS.skills, tooManySkills),
    description: optionalText(FIELD_LABELS.description, JOB_LIMITS.description),
    contactEmails: z.array(contactEmailSchema).max(JOB_LIMITS.contactEmails, tooManyEmails),
    contactPhones: z.array(contactPhoneSchema).max(JOB_LIMITS.contactPhones, tooManyPhones),
    visibility: z.union([z.literal(''), z.enum(VISIBILITIES)]).refine((value): boolean => value !== '', VISIBILITY_REQUIRED),
    /** Used only when `visibility` is COMMUNITY; kept otherwise, so changing one's mind loses nothing. */
    communityIds: z.array(z.string()).max(JOB_LIMITS.communities, COMMUNITIES_TOO_MANY),
  })
  .refine((values) => values.visibility !== 'COMMUNITY' || values.communityIds.length > 0, {
    path: ['communityIds'],
    message: COMMUNITIES_REQUIRED,
    // Also when another field is wrong, so every problem shows at once.
    when: () => true,
  })

export type JobFormInput = z.input<typeof jobFormSchema>
export type JobFormValues = z.output<typeof jobFormSchema>
export type JobFormField = keyof JobFormValues
