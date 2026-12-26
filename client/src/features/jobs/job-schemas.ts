import { z } from 'zod'
import { JOB_DEPARTMENT_CODES } from '@/features/jobs/job-departments'
import { normalizeJobSite } from '@/lib/job-sites'
import { paginationSchema } from '@/types/pagination'
import { APPLICATION_STATUSES } from '@/types/application-status'
import { VISIBILITIES } from '@/types/visibility'

// Optional text fields are `null` when absent (docs/API.md "Jobs"); `nullish` also tolerates a missing key.
const optionalText = z.string().nullish()
const departmentCode = z.enum(JOB_DEPARTMENT_CODES)
/** A missing `department` in an older answer counts as `null`. */
const departmentField = departmentCode.nullish().transform((value) => value ?? null)
/** A missing or unknown website in an older answer counts as `OTHER`. */
const siteField = z.string().nullish().transform((value) => normalizeJobSite(value))

/** The caller's own tracking record of a job: `{ id, status }`, or `null` when they do not track it. */
export const jobApplicationSchema = z.object({
  id: z.string(),
  status: z.enum(APPLICATION_STATUSES),
})

/**
 * The job object of docs/API.md "Jobs". Checked at run time because a wrong shape would crash a render, and the
 * error boundary (U3) would replace the whole page (docs/DECISIONS.md P5, Q8). Extra fields are ignored; URLs are only checked to be
 * text here and are checked again before they become links (lib/web-url.ts). `description` is absent from lists.
 */
export const jobSchema = z.object({
  id: z.string(),
  title: z.string(),
  company: z.string(),
  department: departmentField,
  description: optionalText,
  sourceUrl: z.string(),
  site: siteField,
  applicationUrl: optionalText,
  location: optionalText,
  employmentType: optionalText,
  experience: optionalText,
  salary: optionalText,
  internshipDuration: optionalText,
  skills: z.array(z.string()),
  closingDate: optionalText,
  visibility: z.enum(VISIBILITIES),
  /** Where a COMMUNITY job is shared, as far as the caller may know; empty for any other job. */
  communities: z.array(z.object({ id: z.string(), name: z.string() })).default([]),
  /** HR contacts on the job; empty on older jobs. */
  contactEmails: z.array(z.string()).default([]),
  contactPhones: z.array(z.string()).default([]),
  createdBy: z.object({ name: z.string(), profilePicture: z.string().nullish() }).nullable(),
  isOwner: z.boolean(),
  application: jobApplicationSchema.nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  /** Only community job lists send it; `null` for jobs shared before share times were recorded. */
  sharedAt: z.string().nullable().optional(),
})

export type Job = z.infer<typeof jobSchema>
export type JobApplication = z.infer<typeof jobApplicationSchema>

/** `data` of `GET /api/jobs` (and `/api/jobs/mine`). */
export const jobListSchema = z.object({ jobs: z.array(jobSchema), pagination: paginationSchema })
export type JobList = z.infer<typeof jobListSchema>

/** `data` of `GET /api/jobs/:id`. */
export const jobDetailSchema = z.object({ job: jobSchema })

const filterOptionSchema = z.object({ value: z.string(), count: z.number() })

/** `filters` of `GET /api/jobs/filters`. */
export const jobFiltersSchema = z.object({
  department: z.array(filterOptionSchema),
  workMode: z.array(filterOptionSchema),
  site: z.array(filterOptionSchema).default([]),
  location: z.array(filterOptionSchema),
  experience: z.object({ count: z.number() }),
  jobType: z.array(filterOptionSchema),
  salary: z.array(filterOptionSchema),
  stipend: z.array(filterOptionSchema),
  duration: z.array(filterOptionSchema),
  skill: z.array(filterOptionSchema),
  postedWithin: z.array(filterOptionSchema),
  openOnly: z.object({ count: z.number() }),
})

export type FilterOption = z.infer<typeof filterOptionSchema>
export type JobFilters = z.infer<typeof jobFiltersSchema>

/** `data` of `GET /api/jobs/filters`. */
export const jobFiltersResponseSchema = z.object({ filters: jobFiltersSchema })
