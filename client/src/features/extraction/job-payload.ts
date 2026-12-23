import type { JobFormValues } from '@/features/jobs/job-form-schema'
import type { Department } from '@/features/jobs/job-departments'
import { dedupeSkills } from '@/features/jobs/job-form-values'
import type { Visibility } from '@/types/visibility'

/** The job fields both `POST /api/jobs` and `POST /api/extractions/:id/confirm` take; empty optional fields are `null`. */
export interface JobPayload {
  title: string
  company: string
  department: Department | null
  applicationUrl: string | null
  location: string | null
  employmentType: string | null
  experience: string | null
  salary: string | null
  internshipDuration: string | null
  closingDate: string | null
  skills: string[]
  description: string | null
  contactEmails: string[]
  contactPhones: string[]
  visibility: Visibility
  /** Only with `visibility: COMMUNITY`. */
  communityIds?: string[]
}

/** `POST /api/jobs` also needs the address of the posting. Confirming a draft must NOT send it (the task owns it). */
export interface CreateJobPayload extends JobPayload {
  sourceUrl: string
}

/** Confirming sends `sourceUrl` only when the task had none (a post without a link). */
export interface ConfirmJobPayload extends JobPayload {
  sourceUrl?: string
}

/**
 * The form refuses an unchosen visibility, so this only fails if that check is ever bypassed. Failing here keeps
 * a job from being created with a visibility nobody chose (docs/DECISIONS.md H12, J4).
 */
export function requireVisibility(value: JobFormValues['visibility']): Visibility {
  if (value === '') throw new Error('A visibility must be chosen before a job is added.')
  return value
}

/** The checked form values as the server wants them (without the posting's address). */
export function toJobPayload(values: JobFormValues): JobPayload {
  return {
    title: values.title,
    company: values.company,
    department: values.department || null,
    applicationUrl: values.applicationUrl || null,
    location: values.location || null,
    employmentType: values.employmentType || null,
    experience: values.experience || null,
    salary: values.salary || null,
    internshipDuration: values.internshipDuration || null,
    closingDate: values.closingDate || null,
    skills: dedupeSkills(values.skills),
    description: values.description || null,
    contactEmails: [...values.contactEmails],
    contactPhones: [...values.contactPhones],
    visibility: requireVisibility(values.visibility),
    ...(values.visibility === 'COMMUNITY' && { communityIds: values.communityIds }),
  }
}

export function toCreatePayload(values: JobFormValues): CreateJobPayload {
  return { ...toJobPayload(values), sourceUrl: values.sourceUrl }
}

export function toConfirmPayload(values: JobFormValues, includeSourceUrl: boolean): ConfirmJobPayload {
  return { ...toJobPayload(values), ...(includeSourceUrl ? { sourceUrl: values.sourceUrl } : {}) }
}
