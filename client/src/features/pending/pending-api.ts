import { pendingTasksResponseSchema, type PendingTasks } from '@/features/extraction/extraction-schemas'
import { apiGet } from '@/services/api-client'
import { parseResponse } from '@/services/parse-response'

/** Posts per page on Pending posts, the server's default. */
export const PENDING_PAGE_SIZE = 20

/** `GET /api/extractions/pending`: the caller's own pending extension posts, newest first. */
export async function fetchPendingPosts(page: number, signal?: AbortSignal): Promise<PendingTasks> {
  const body = await apiGet<unknown>('/extractions/pending', {
    params: { page, limit: PENDING_PAGE_SIZE },
    signal,
  })
  return parseResponse(pendingTasksResponseSchema, body)
}
