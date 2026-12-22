import { keepPreviousData, useQuery } from '@tanstack/react-query'
import type { ExploreParams } from '@/features/jobs/jobs-api'
import { fetchJobFilters, jobKeys } from '@/features/jobs/jobs-api'

/** Counts and options for the filter panel. While filters change the previous counts stay on screen. */
export function useJobFilters(params: ExploreParams) {
  return useQuery({
    queryKey: jobKeys.filters(params),
    queryFn: ({ signal }) => fetchJobFilters(params, signal),
    placeholderData: keepPreviousData,
  })
}
