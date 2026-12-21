import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  deleteJobPreferences,
  fetchJobPreferences,
  jobPreferencesKeys,
  saveJobPreferences,
  type JobPreferencesInput,
  type JobPreferencesState,
} from '@/features/job-preferences/job-preferences-api'
import { REMOVED, REMOVE_FAILED, SAVED } from '@/features/job-preferences/job-preferences-copy'
import { matchesKeys, type MatchesState } from '@/features/matches/matches-api'
import { describeError } from '@/lib/describe-error'

/** The signed-in person's job preferences. */
export function useJobPreferences() {
  return useQuery({ queryKey: jobPreferencesKeys.all, queryFn: ({ signal }) => fetchJobPreferences(signal), staleTime: 0 })
}

/** Replaces the whole record. Failures are shown in the form, not as toasts. */
export function useSaveJobPreferences() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (preferences: JobPreferencesInput) => saveJobPreferences(preferences),
    onSuccess: async (state) => {
      // An answer to an earlier question must not overwrite the new state.
      await Promise.all([
        queryClient.cancelQueries({ queryKey: jobPreferencesKeys.all }),
        queryClient.cancelQueries({ queryKey: matchesKeys.all }),
      ])
      queryClient.setQueryData<JobPreferencesState>(jobPreferencesKeys.all, state)
      void queryClient.invalidateQueries({ queryKey: matchesKeys.all })
      toast.success(SAVED)
    },
  })
}

export function useDeleteJobPreferences() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: deleteJobPreferences,
    onSuccess: async () => {
      await Promise.all([
        queryClient.cancelQueries({ queryKey: jobPreferencesKeys.all }),
        queryClient.cancelQueries({ queryKey: matchesKeys.all }),
      ])
      queryClient.setQueryData<JobPreferencesState>(jobPreferencesKeys.all, (state) =>
        state ? { ...state, preferences: null } : { preferences: null },
      )
      queryClient.setQueryData<MatchesState>(matchesKeys.all, (state) =>
        state ? { ...state, matches: [], run: null } : state,
      )
      void queryClient.invalidateQueries({ queryKey: matchesKeys.all })
      toast.success(REMOVED)
    },
    onError: (error) => {
      toast.error(REMOVE_FAILED, { description: describeError(error) })
    },
  })
}
