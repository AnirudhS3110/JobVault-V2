import { appendExploreFilters, type ExploreParams } from '@/features/jobs/explore-filters'
import {
  jobDetailSchema,
  jobFiltersResponseSchema,
  jobListSchema,
  type Job,
  type JobFilters,
  type JobList,
} from '@/features/jobs/job-schemas'
import { apiGet } from '@/services/api-client'
import { parseResponse } from '@/services/parse-response'

export type { ExploreParams } from '@/features/jobs/explore-filters'

/** Jobs per page: the server's default (docs/API.md "Jobs"). */
export const EXPLORE_PAGE_SIZE = 20

/** Query keys of the jobs feature. Mutations that change jobs or applications invalidate `jobKeys.all`. */
export const jobKeys = {
  all: ['jobs'] as const,
  explore: (params: ExploreParams) => ['jobs', 'explore', params] as const,
  filters: (params: ExploreParams) =>
    [
      'jobs',
      'filters',
      {
        q: params.q,
        department: params.department,
        workMode: params.workMode,
        site: params.site,
        location: params.location,
        experience: params.experience,
        jobType: params.jobType,
        salary: params.salary,
        stipend: params.stipend,
        duration: params.duration,
        skill: params.skill,
        postedWithin: params.postedWithin,
        openOnly: params.openOnly,
      },
    ] as const,
  detail: (id: string) => ['jobs', 'detail', id] as const,
}

/** A job id is 24 hex characters; anything else would be a 400 from the server, so it is never requested. */
export function isJobId(value: string): boolean {
  return /^[a-f0-9]{24}$/i.test(value)
}

/** The search and active filters as repeated query keys (without `[]`), shared by the list and its counts. */
function filterSearch(params: ExploreParams): URLSearchParams {
  const search = new URLSearchParams()
  if (params.q) search.set('q', params.q)
  appendExploreFilters(search, params)
  return search
}

export async function fetchExploreJobs(params: ExploreParams, signal?: AbortSignal): Promise<JobList> {
  const search = filterSearch(params)
  search.set('page', String(params.page))
  search.set('limit', String(EXPLORE_PAGE_SIZE))
  const body = await apiGet<unknown>('/jobs', { params: search, signal })
  return parseResponse(jobListSchema, body)
}

export async function fetchJobFilters(params: ExploreParams, signal?: AbortSignal): Promise<JobFilters> {
  const search = filterSearch(params)
  // Page, limit and sort do not change the counts (docs/superpowers/plans/2026-12-22-explore-filters.md).
  search.delete('sort')
  const body = await apiGet<unknown>('/jobs/filters', { params: search, signal })
  return parseResponse(jobFiltersResponseSchema, body).filters
}

export async function fetchJob(id: string, signal?: AbortSignal): Promise<Job> {
  const body = await apiGet<unknown>(`/jobs/${id}`, { signal })
  return parseResponse(jobDetailSchema, body).job
}
