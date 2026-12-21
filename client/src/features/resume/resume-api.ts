import { z } from 'zod'
import { JOB_TYPES } from '@/features/job-preferences/job-preferences-api'
import { apiDelete, apiGet, apiPost } from '@/services/api-client'
import { parseResponse } from '@/services/parse-response'

export const resumeKeys = { all: ['resume'] as const }

/** 5 MB can take a while to send; the server checks the limit too. */
export const RESUME_UPLOAD_TIMEOUT_MS = 120_000

const resumeErrorSchema = z.object({
  code: z.string(),
  message: z.string(),
})

/** The draft has the fields of job preferences without `updatedAt` (docs/API.md "Resume"). */
const resumeDraftSchema = z.object({
  roles: z.array(z.string()),
  skills: z.array(z.string()),
  experienceYears: z.number().nullable(),
  summary: z.string().nullable(),
  locations: z.array(z.string()),
  jobTypes: z.array(z.enum(JOB_TYPES)),
})

const resumeSchema = z.object({
  status: z.enum(['QUEUED', 'PROCESSING', 'READY', 'FAILED']),
  sizeBytes: z.number(),
  uploadedAt: z.string(),
  draft: resumeDraftSchema.nullable(),
  error: resumeErrorSchema.nullable(),
})

/** `data` of every resume endpoint except the two `DELETE`s. `resume` is null when none is stored. */
const resumeStateSchema = z.object({
  available: z.boolean(),
  resume: resumeSchema.nullable(),
})

export type ResumeError = z.infer<typeof resumeErrorSchema>
export type ResumeDraft = z.infer<typeof resumeDraftSchema>
export type Resume = z.infer<typeof resumeSchema>
export type ResumeStatus = Resume['status']
export type ResumeState = z.infer<typeof resumeStateSchema>

export async function fetchResume(signal?: AbortSignal): Promise<ResumeState> {
  return parseResponse(resumeStateSchema, await apiGet<unknown>('/resume', { signal }))
}

/** The body is the PDF itself, not a form or JSON (docs/API.md "Resume"). */
export async function uploadResume(file: File): Promise<ResumeState> {
  return parseResponse(
    resumeStateSchema,
    await apiPost<unknown>('/resume', file, {
      headers: { 'Content-Type': 'application/pdf' },
      timeout: RESUME_UPLOAD_TIMEOUT_MS,
    }),
  )
}

export async function readResumeAgain(): Promise<ResumeState> {
  return parseResponse(resumeStateSchema, await apiPost<unknown>('/resume/read'))
}

export async function clearResumeDraft(): Promise<void> {
  await apiDelete<unknown>('/resume/draft')
}

export async function removeResume(): Promise<void> {
  await apiDelete<unknown>('/resume')
}
