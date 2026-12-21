import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { aiKeyKeys } from '@/features/ai-key/ai-key-api'
import { jobPreferencesKeys } from '@/features/job-preferences/job-preferences-api'
import {
  MATCH_POLL_MS,
  fetchMatches,
  matchesKeys,
  startMatchRun,
  type MatchRun,
  type MatchesState,
  type MatchesStartState,
} from '@/features/matches/matches-api'
import { isApiError } from '@/services/api-error'

function isActive(run: MatchRun | null | undefined): boolean {
  return run?.status === 'QUEUED' || run?.status === 'PROCESSING'
}

/** The signed-in person's matches and latest run. Polling stops by itself when the run ends or the page is left. */
export function useMatches() {
  return useQuery({
    queryKey: matchesKeys.all,
    queryFn: ({ signal }) => fetchMatches(signal),
    staleTime: 0,
    refetchInterval: ({ state }) => (isActive(state.data?.run) ? MATCH_POLL_MS : false),
  })
}

export function useStartMatchRun() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: startMatchRun,
    onSuccess: async (state: MatchesStartState) => {
      // An answer to an earlier question must not overwrite the new state.
      await queryClient.cancelQueries({ queryKey: matchesKeys.all })
      queryClient.setQueryData<MatchesState>(matchesKeys.all, state)
    },
    onError: (error) => {
      if (!isApiError(error)) return
      if (error.code === 'AI_KEY_REQUIRED' || error.code === 'AI_KEY_REJECTED') {
        void queryClient.invalidateQueries({ queryKey: aiKeyKeys.all })
      }
      if (error.code === 'PREFERENCES_REQUIRED') {
        void queryClient.invalidateQueries({ queryKey: jobPreferencesKeys.all })
      }
      if (error.code === 'MATCHING_UNAVAILABLE') {
        void queryClient.invalidateQueries({ queryKey: matchesKeys.all })
      }
    },
  })
}
