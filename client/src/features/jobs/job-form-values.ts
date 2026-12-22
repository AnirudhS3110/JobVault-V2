import type { Department } from '@/features/jobs/job-departments'
import type { JobFormValues } from '@/features/jobs/job-form-schema'
import type { Job } from '@/features/jobs/job-schemas'
import { toDateInputValue } from '@/lib/calendar-date'
import type { Visibility } from '@/types/visibility'

/** An empty form: no visibility chosen yet (a new job never gets a silent default). */
export function emptyJobFormValues(): JobFormValues {
  return {
    title: '',
    company: '',
    department: '',
    sourceUrl: '',
    applicationUrl: '',
    location: '',
    employmentType: '',
    experience: '',
    salary: '',
    internshipDuration: '',
    closingDate: '',
    skills: [],
    description: '',
    contactEmails: [],
    contactPhones: [],
    visibility: '',
    communityIds: [],
  }
}

/** The values for a job being added from a community's page: that community, already chosen. */
export function sharedInCommunity(values: JobFormValues, communityId: string | null): JobFormValues {
  return communityId === null ? values : { ...values, visibility: 'COMMUNITY', communityIds: [communityId] }
}

/** The form's starting values for a job the server returned (with its description). */
export function toFormValues(job: Job): JobFormValues {
  return {
    title: job.title,
    company: job.company,
    department: job.department ?? '',
    sourceUrl: job.sourceUrl,
    applicationUrl: job.applicationUrl ?? '',
    location: job.location ?? '',
    employmentType: job.employmentType ?? '',
    experience: job.experience ?? '',
    salary: job.salary ?? '',
    internshipDuration: job.internshipDuration ?? '',
    closingDate: toDateInputValue(job.closingDate),
    skills: [...job.skills],
    description: job.description ?? '',
    contactEmails: [...job.contactEmails],
    contactPhones: [...job.contactPhones],
    visibility: job.visibility,
    communityIds: job.communities.map((community) => community.id),
  }
}

/** The fields `PATCH /api/jobs/:id` accepts; send only the ones that changed. `null` clears an optional field. */
export interface JobChanges {
  title?: string
  company?: string
  department?: Department | null
  sourceUrl?: string
  applicationUrl?: string | null
  location?: string | null
  employmentType?: string | null
  experience?: string | null
  salary?: string | null
  internshipDuration?: string | null
  closingDate?: string | null
  skills?: string[]
  description?: string | null
  contactEmails?: string[]
  contactPhones?: string[]
  visibility?: Visibility
  /** Sent together with `visibility: COMMUNITY`, always the whole list. */
  communityIds?: string[]
}

function trimmedText(values: JobFormValues): JobFormValues {
  return {
    ...values,
    title: values.title.trim(),
    company: values.company.trim(),
    sourceUrl: values.sourceUrl.trim(),
    applicationUrl: values.applicationUrl.trim(),
    location: values.location.trim(),
    employmentType: values.employmentType.trim(),
    experience: values.experience.trim(),
    salary: values.salary.trim(),
    internshipDuration: values.internshipDuration.trim(),
    description: values.description.trim(),
  }
}

const REQUIRED_FIELDS = ['title', 'company', 'sourceUrl'] as const
const OPTIONAL_FIELDS = [
  'applicationUrl',
  'location',
  'employmentType',
  'experience',
  'salary',
  'internshipDuration',
  'closingDate',
  'description',
] as const

/** The same skill twice, in any letter case, is one skill (the server drops the later one). */
export function dedupeSkills(skills: readonly string[]): string[] {
  const seen = new Set<string>()
  return skills.filter((skill) => {
    const key = skill.toLowerCase()
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((item, index) => item === b[index])
}

/**
 * What differs between the submitted values and the job as the server has it. Sending only that keeps a PATCH from
 * overwriting a field that somebody changed elsewhere; an empty optional box becomes `null`, which clears it. The
 * submitted text is trimmed, so the saved text is compared trimmed too: a field that differs only by padding spaces
 * is not a change.
 */
export function changedFields(values: JobFormValues, job: Job): JobChanges {
  const saved = trimmedText(toFormValues(job))
  const changes: JobChanges = {}

  for (const field of REQUIRED_FIELDS) {
    if (values[field] !== saved[field]) changes[field] = values[field]
  }
  for (const field of OPTIONAL_FIELDS) {
    if (values[field] !== saved[field]) changes[field] = values[field] || null
  }
  if (values.department !== saved.department) changes.department = values.department || null
  const skills = dedupeSkills(values.skills)
  if (!sameList(skills, saved.skills)) changes.skills = skills
  if (!sameList(values.contactEmails, saved.contactEmails)) changes.contactEmails = [...values.contactEmails]
  if (!sameList(values.contactPhones, saved.contactPhones)) changes.contactPhones = [...values.contactPhones]
  if (values.visibility === 'COMMUNITY') {
    if (saved.visibility !== 'COMMUNITY' || !sameList([...values.communityIds].sort(), [...saved.communityIds].sort())) {
      changes.visibility = 'COMMUNITY'
      changes.communityIds = values.communityIds
    }
  } else if (values.visibility !== '' && values.visibility !== saved.visibility) {
    changes.visibility = values.visibility
  }
  return changes
}

export function hasChanges(changes: JobChanges): boolean {
  return Object.keys(changes).length > 0
}
