import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { applicationKeys, createApplication, deleteApplication } from '@/features/applications/applications-api'
import { PENDING_APPLICATION_ID, withApplication } from '@/features/jobs/job-cache'
import type { JobApplication } from '@/features/jobs/job-schemas'
import { jobKeys } from '@/features/jobs/jobs-api'
import { matchesKeys } from '@/features/matches/matches-api'
import { dashboardKeys } from '@/features/dashboard/dashboard-api'
import { describeError } from '@/lib/describe-error'
import { isApiError } from '@/services/api-error'

function setApplication(queryClient: QueryClient, jobId: string, application: JobApplication | null) {
  queryClient.setQueriesData({ queryKey: jobKeys.all }, (data: unknown) => withApplication(data, jobId, application))
  queryClient.setQueriesData({ queryKey: matchesKeys.all }, (data: unknown) =>
    withApplication(data, jobId, application),
  )
}

/**
 * A save or un-save changes the job's badge, the matches list, the tracker and the dashboard counts
 * (docs/FRONTEND_ROADMAP.md section 3).
 */
function invalidateAfterChange(queryClient: QueryClient) {
  void queryClient.invalidateQueries({ queryKey: jobKeys.all })
  void queryClient.invalidateQueries({ queryKey: matchesKeys.all })
  void queryClient.invalidateQueries({ queryKey: applicationKeys.all })
  void queryClient.invalidateQueries({ queryKey: dashboardKeys.all })
}

async function showOptimistically(queryClient: QueryClient, jobId: string, application: JobApplication | null) {
  // A refetch that finishes after the change would put the old state back.
  await Promise.all([
    queryClient.cancelQueries({ queryKey: jobKeys.all }),
    queryClient.cancelQueries({ queryKey: matchesKeys.all }),
  ])
  setApplication(queryClient, jobId, application)
}

/**
 * Save and un-save for one job, applied to every cached copy of the job at once and undone for that job alone
 * if the server refuses (docs/DECISIONS.md Q4). Everything runs in the mutation options, not in `mutate()`
 * callbacks, so it still completes if the row that started it is unmounted (a page change).
 */
export function useSaveJob(jobId: string) {
  const queryClient = useQueryClient()

  const save = useMutation({
    mutationFn: () => createApplication(jobId),
    onMutate: () => showOptimistically(queryClient, jobId, { id: PENDING_APPLICATION_ID, status: 'SAVED' }),
    onSuccess: (application) => {
      // The real id is needed to un-save.
      setApplication(queryClient, jobId, application)
      toast.success('Saved to your tracker')
    },
    onError: (error) => {
      setApplication(queryClient, jobId, null)
      if (isApiError(error) && error.code === 'NOT_FOUND') {
        toast.error('This job is no longer available', { description: 'It was removed or made private.' })
      } else {
        toast.error("Couldn't save this job", { description: describeError(error) })
      }
    },
    onSettled: () => invalidateAfterChange(queryClient),
  })

  const unsave = useMutation({
    mutationFn: async (application: JobApplication) => {
      try {
        await deleteApplication(application.id)
      } catch (error) {
        // Already gone (removed in another tab): the job is not tracked, which is what was asked for.
        if (!(isApiError(error) && error.code === 'NOT_FOUND')) throw error
      }
    },
    onMutate: () => showOptimistically(queryClient, jobId, null),
    onSuccess: () => toast.success('Removed from your tracker'),
    onError: (error, application) => {
      setApplication(queryClient, jobId, application)
      toast.error("Couldn't remove this job from your tracker", { description: describeError(error) })
    },
    onSettled: () => invalidateAfterChange(queryClient),
  })

  return { save, unsave }
}
