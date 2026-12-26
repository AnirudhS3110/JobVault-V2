import { pendingTasksResponseSchema, type PendingTasks } from '@/features/extraction/extraction-schemas'
import type { JobSite } from '@/lib/job-sites'
import { apiGet } from '@/services/api-client'
import { parseResponse } from '@/services/parse-response'

/** Posts per page on Pending posts, the server's default. */
export const PENDING_PAGE_SIZE = 20

/** `GET /api/extractions/pending`: the caller's own pending extension posts, newest first. */
export async function fetchPendingPosts(
  page: number,
  sites: readonly JobSite[] = [],
  signal?: AbortSignal,
): Promise<PendingTasks> {
  const search = new URLSearchParams()
  search.set('page', String(page))
  search.set('limit', String(PENDING_PAGE_SIZE))
  for (const site of sites) search.append('site', site)
  const body = await apiGet<unknown>('/extractions/pending', {
    params: search,
    signal,
  })
  return parseResponse(pendingTasksResponseSchema, body)
}
