import { keepPreviousData, useQuery } from '@tanstack/react-query'
import type { ExploreParams } from '@/features/jobs/jobs-api'
import { fetchExploreJobs, jobKeys } from '@/features/jobs/jobs-api'

/** One page of public jobs. While the next page loads, the previous one stays on screen (`isPlaceholderData`). */
export function useExploreJobs(params: ExploreParams) {
  return useQuery({
    queryKey: jobKeys.explore(params),
    queryFn: ({ signal }) => fetchExploreJobs(params, signal),
    placeholderData: keepPreviousData,
  })
}
