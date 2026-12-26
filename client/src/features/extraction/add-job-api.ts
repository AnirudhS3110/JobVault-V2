import { extractionTaskResponseSchema, type ExtractionTask } from '@/features/extraction/extraction-schemas'
import type { ConfirmJobPayload, CreateJobPayload } from '@/features/extraction/job-payload'
import { jobDetailSchema, type Job } from '@/features/jobs/job-schemas'
import type { JobSite } from '@/lib/job-sites'
import { apiGet, apiPost } from '@/services/api-client'
import { parseResponse } from '@/services/parse-response'

/** Query keys of the extraction feature. A confirmed draft invalidates its own key, the jobs and the HR contacts. */
export const extractionKeys = {
  all: ['extractions'] as const,
  detail: (id: string) => ['extractions', id] as const,
  pendingAll: ['extractions', 'pending'] as const,
  pending: (page: number, sites: readonly JobSite[] = []) => ['extractions', 'pending', page, sites] as const,
}

/** A task id is 24 hex characters; anything else would be a 400 from the server, so it is never requested. */
export function isExtractionId(value: string): boolean {
  return /^[a-f0-9]{24}$/i.test(value)
}

/**
 * `POST /api/extractions`: 202 for a new task, 200 when the person already has an unfinished one for the same address
 * (that one is returned). Both mean "poll this task".
 */
export async function createExtraction(url: string): Promise<ExtractionTask> {
  const body = await apiPost<unknown>('/extractions', { url })
  return parseResponse(extractionTaskResponseSchema, body).task
}

/** `GET /api/extractions/:id`: the task as it is now. */
export async function fetchExtraction(id: string, signal?: AbortSignal): Promise<ExtractionTask> {
  const body = await apiGet<unknown>(`/extractions/${id}`, { signal })
  return parseResponse(extractionTaskResponseSchema, body).task
}

/** `POST /api/extractions/:id/confirm`: 201 for the new job, 200 with the same job when confirmed before. */
export async function confirmExtraction(id: string, payload: ConfirmJobPayload): Promise<Job> {
  const body = await apiPost<unknown>(`/extractions/${id}/confirm`, payload)
  return parseResponse(jobDetailSchema, body).job
}

/** `POST /api/extractions/:id/retry`: reads a failed extension post again and returns it queued. */
export async function retryExtraction(id: string): Promise<ExtractionTask> {
  const body = await apiPost<unknown>(`/extractions/${id}/retry`)
  return parseResponse(extractionTaskResponseSchema, body).task
}

/** `POST /api/extractions/:id/dismiss`: hides a pending post (204). */
export async function dismissExtraction(id: string): Promise<void> {
  await apiPost<unknown>(`/extractions/${id}/dismiss`)
}

/** `POST /api/jobs`: a job typed in by hand. */
export async function createJob(payload: CreateJobPayload): Promise<Job> {
  const body = await apiPost<unknown>('/jobs', payload)
  return parseResponse(jobDetailSchema, body).job
}
