import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { patchJob } from '@/features/contributions/contributions-api'
import { JOB_GONE, UPDATE_FAILED } from '@/features/contributions/contributions-copy'
import { invalidateJobChange } from '@/features/contributions/invalidate-job-change'
import type { JobChanges } from '@/features/jobs/job-form-values'
import type { Job } from '@/features/jobs/job-schemas'
import { jobKeys } from '@/features/jobs/jobs-api'
import { describeError } from '@/lib/describe-error'
import { isApiError } from '@/services/api-error'

export interface JobUpdate {
  changes: JobChanges
  /** What the toast says on success: it names the action the person took ("Job updated", "Made private"). */
  message: string
  /** What the toast says when the save fails, with the server's reason below it. */
  failure?: string
}

/**
 * Saves some fields of one job. Not optimistic: the person has confirmed or has the form open, and the answer may be
 * a refusal. The answer replaces the cached job page; the lists and the tracker are reloaded. A
 * `VALIDATION_ERROR` is for the form to show next to its field, so it gets no toast; any other failure does. All of it
 * runs in the mutation options, so it completes even if the page that started it has been left.
 */
export function useUpdateJob(id: string) {
  const queryClient = useQueryClient()

  return useMutation<Job, unknown, JobUpdate>({
    mutationKey: ['jobs', 'update', id],
    mutationFn: ({ changes }) => patchJob(id, changes),
    onSuccess: (job, { message }) => {
      queryClient.setQueryData(jobKeys.detail(id), job)
      toast.success(message)
    },
    onError: (error, { failure = UPDATE_FAILED }) => {
      if (isApiError(error) && error.code === 'VALIDATION_ERROR') return
      if (isApiError(error) && error.code === 'NOT_FOUND') toast.error(JOB_GONE)
      else toast.error(failure, { description: describeError(error) })
    },
    onSettled: () => invalidateJobChange(queryClient),
  })
}
