import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { dismissExtraction, extractionKeys, retryExtraction } from '@/features/extraction/add-job-api'
import { isFinished } from '@/features/extraction/extraction-schemas'
import { fetchPendingPosts } from '@/features/pending/pending-api'
import { REMOVE_CONFIRMED, REMOVE_FAILED, RETRY_FAILED } from '@/features/pending/pending-copy'
import type { JobSite } from '@/lib/job-sites'
import { describeError } from '@/lib/describe-error'

/** How often the page refreshes itself while a post is still waiting or being read. */
export const PENDING_POLL_MS = 4000

/**
 * One page of pending posts. While any card is unfinished the page refreshes itself every 4 seconds;
 * once all are finished it stops. A finished draft from the review form is refetched on the way back.
 */
export function usePendingPosts(page: number, sites: readonly JobSite[] = []) {
  return useQuery({
    queryKey: extractionKeys.pending(page, sites),
    queryFn: ({ signal }) => fetchPendingPosts(page, sites, signal),
    placeholderData: keepPreviousData,
    staleTime: 0,
    refetchInterval: (query) => {
      const tasks = query.state.data?.tasks
      if (!tasks || !tasks.some((task) => !isFinished(task))) return false
      return PENDING_POLL_MS
    },
  })
}

export function useRetryPendingPost() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => retryExtraction(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: extractionKeys.pendingAll })
    },
    onError: (error) => {
      toast.error(RETRY_FAILED, { description: describeError(error) })
    },
  })
}

export function useRemovePendingPost() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => dismissExtraction(id),
    onSuccess: () => {
      toast.success(REMOVE_CONFIRMED)
      void queryClient.invalidateQueries({ queryKey: extractionKeys.pendingAll })
    },
    onError: (error) => {
      toast.error(REMOVE_FAILED, { description: describeError(error) })
    },
  })
}
