import { jobDetailSchema, jobListSchema, type Job, type JobList } from '@/features/jobs/job-schemas'
import type { JobChanges } from '@/features/jobs/job-form-values'
import { apiDelete, apiGet, apiPatch } from '@/services/api-client'
import { parseResponse } from '@/services/parse-response'

/** Which of the person's own jobs to list: everything, or one visibility. Kept in the URL as `?visibility=`. */
export type VisibilityFilter = 'all' | 'public' | 'community' | 'private'

export interface ContributionParams {
  /** Search text, already trimmed and at most 100 characters; empty means no search. */
  q: string
  visibility: VisibilityFilter
  /** Starts at 1. */
  page: number
}

/** Jobs per page: the server's default (docs/API.md "Jobs"). */
export const CONTRIBUTIONS_PAGE_SIZE = 20

/**
 * Query keys of My Contributions. They start with `['jobs']`, so everything that invalidates the jobs feature
 * reloads this list too.
 */
export const contributionKeys = {
  list: (params: ContributionParams) => ['jobs', 'mine', params] as const,
}

/** Why a creator deletes a job (docs/API.md "Jobs", `DELETE /api/jobs/:id?reason=`). Anyone tracking it is told. */
export type DeletionReason = 'REMOVED_BY_CREATOR' | 'FAKE_OR_MISLEADING'

/** `GET /api/jobs/mine`: the caller's own non-deleted jobs, newest first, with `visibility` and without the description. */
export async function fetchMyJobs(params: ContributionParams, signal?: AbortSignal): Promise<JobList> {
  const body = await apiGet<unknown>('/jobs/mine', {
    params: {
      q: params.q || undefined,
      visibility: params.visibility === 'all' ? undefined : params.visibility.toUpperCase(),
      page: params.page,
      limit: CONTRIBUTIONS_PAGE_SIZE,
    },
    signal,
  })
  return parseResponse(jobListSchema, body)
}

/** `PATCH /api/jobs/:id`: send only the fields that changed. Answers with the updated job. */
export async function patchJob(id: string, changes: JobChanges): Promise<Job> {
  const body = await apiPatch<unknown>(`/jobs/${id}`, changes)
  return parseResponse(jobDetailSchema, body).job
}

/** `DELETE /api/jobs/:id?reason=`: removes the job for everyone and records why. */
export async function deleteJob(id: string, reason: DeletionReason): Promise<void> {
  await apiDelete<unknown>(`/jobs/${id}`, { params: { reason } })
}
