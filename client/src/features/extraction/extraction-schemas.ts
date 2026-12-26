import { z } from 'zod'
import { JOB_DEPARTMENT_CODES } from '@/features/jobs/job-departments'
import { normalizeJobSite } from '@/lib/job-sites'
import { paginationSchema } from '@/types/pagination'

const departmentCode = z.enum(JOB_DEPARTMENT_CODES)

/** The states of a task (docs/API.md "Extraction"). */
export const EXTRACTION_STATUSES = ['QUEUED', 'PROCESSING', 'COMPLETED', 'FAILED'] as const
export type ExtractionStatus = (typeof EXTRACTION_STATUSES)[number]

/** Where a task came from: a pasted link, or the browser extension. */
export const EXTRACTION_ORIGINS = ['LINK', 'EXTENSION'] as const
export type ExtractionOrigin = (typeof EXTRACTION_ORIGINS)[number]

/** Who could see the post on LinkedIn. */
export const EXTRACTION_AUDIENCES = ['PUBLIC', 'LIMITED', 'UNKNOWN'] as const
export type ExtractionAudience = (typeof EXTRACTION_AUDIENCES)[number]

export const CAPTURED_POST_KINDS = ['POST', 'JOB', 'PAGE'] as const
export type CapturedPostKind = (typeof CAPTURED_POST_KINDS)[number]

/** What the extension read from the page, kept until reading succeeds. Every value is plain text. */
export const capturedPostSchema = z.object({
  kind: z.enum(CAPTURED_POST_KINDS),
  text: z.string(),
  cutOff: z.boolean(),
  author: z.string().nullish(),
  title: z.string().nullish(),
  company: z.string().nullish(),
  location: z.string().nullish(),
})
export type CapturedPost = z.infer<typeof capturedPostSchema>

/**
 * The stages a running task passes through, in order. `COMPLETED` and `FAILED` are also stages on the server but
 * are shown as the end of the task, not as a step.
 */
export const PROGRESS_STAGES = ['QUEUED', 'URL_VALIDATED', 'OPENING_PAGE', 'EXTRACTING_METADATA', 'NORMALIZING'] as const
export type ProgressStage = (typeof PROGRESS_STAGES)[number]

// Fields the page did not state are `null` (docs/API.md); `nullish` also tolerates a missing key.
const optionalText = z.string().nullish()

/**
 * What the page said about the job. Every string comes from an arbitrary web page: it is rendered as plain text only
 * (docs/KNOWN_ISSUES.md "Extracted text is untrusted").
 */
export const extractedDataSchema = z.object({
  title: optionalText,
  company: optionalText,
  department: departmentCode.nullish(),
  description: optionalText,
  applicationUrl: optionalText,
  location: optionalText,
  employmentType: optionalText,
  experience: optionalText,
  salary: optionalText,
  internshipDuration: optionalText,
  skills: z.array(z.string()).nullish(),
  closingDate: optionalText,
  contactEmails: z.array(z.string()).nullish(),
  contactPhones: z.array(z.string()).nullish(),
  usedAi: z.boolean().nullish(),
})

/**
 * The task object of docs/API.md "Extraction". Checked at run time because a wrong shape would crash a render, and the
 * error boundary (U3) would replace the whole page (docs/DECISIONS.md P5, Q8). `stage` and the error code stay plain text so a value this
 * client does not know yet still shows a sensible screen instead of an error.
 */
export const extractionTaskSchema = z.object({
  id: z.string(),
  sourceUrl: z.string().nullable(),
  status: z.enum(EXTRACTION_STATUSES),
  stage: z.string(),
  extractedData: extractedDataSchema.nullish(),
  error: z.object({ code: z.string(), message: z.string() }).nullish(),
  jobId: z.string().nullish(),
  origin: z.enum(EXTRACTION_ORIGINS).default('LINK'),
  audience: z.enum(EXTRACTION_AUDIENCES).default('UNKNOWN'),
  captured: capturedPostSchema.nullable().default(null),
  createdAt: z.string(),
  expiresAt: z.string().nullish(),
})

export type ExtractionTask = z.infer<typeof extractionTaskSchema>
export type ExtractedData = z.infer<typeof extractedDataSchema>

/** `data` of `POST /api/extractions` and `GET /api/extractions/:id`. */
export const extractionTaskResponseSchema = z.object({ task: extractionTaskSchema })

const siteCountSchema = z.object({
  value: z.string().transform((value) => normalizeJobSite(value)),
  count: z.number(),
})

/** `data` of `GET /api/extractions/pending`. An older answer without site counts is empty. */
export const pendingTasksResponseSchema = z.object({
  tasks: z.array(extractionTaskSchema),
  pagination: paginationSchema,
  sites: z.array(siteCountSchema).default([]),
})
export type PendingTasks = z.infer<typeof pendingTasksResponseSchema>

/** True once the task will not change any more. */
export function isFinished(task: Pick<ExtractionTask, 'status'>): boolean {
  return task.status === 'COMPLETED' || task.status === 'FAILED'
}

/** The step a running task is on, or `null` for a stage that is not a step (or one this client does not know). */
export function progressStageOf(stage: string): ProgressStage | null {
  return PROGRESS_STAGES.find((name) => name === stage) ?? null
}
