import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { confirmExtraction, extractionKeys } from '@/features/extraction/add-job-api'
import { ADD_FAILED, CONFIRM_NOT_COMPLETED, JOB_ADDED } from '@/features/extraction/extraction-copy'
import type { ExtractionTask } from '@/features/extraction/extraction-schemas'
import { invalidateAfterJobAdded } from '@/features/extraction/invalidate-after-add'
import { toConfirmPayload } from '@/features/extraction/job-payload'
import type { JobFormValues } from '@/features/jobs/job-form-schema'
import { describeError } from '@/lib/describe-error'
import { isApiError } from '@/services/api-error'

/** What a failed confirm means for the page; the page shows a panel for `expired` and `deleted`. */
export type ConfirmFailure = 'validation' | 'expired' | 'deleted' | 'not-completed' | 'other'

export function confirmFailureOf(error: unknown): ConfirmFailure {
  if (!isApiError(error)) return 'other'
  if (error.code === 'VALIDATION_ERROR') return 'validation'
  if (error.code === 'EXTRACTION_ALREADY_CONFIRMED') return 'deleted'
  if (error.code === 'EXTRACTION_NOT_COMPLETED') return 'not-completed'
  if (error.status === 404) return 'expired'
  return 'other'
}

/**
 * Saves a reviewed draft as a job: `POST /api/extractions/:id/confirm` (201, or 200 with the same job when it was
 * already confirmed, so a double submit creates nothing twice). A field problem is left to the form, which shows the
 * server's message next to the field; an expired or already-used draft is shown by the page; the rest is a toast.
 * Runs in the mutation options, so it completes even if the form is unmounted.
 */
export function useConfirmExtraction(taskId: string, includeSourceUrl = false) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (values: JobFormValues) => confirmExtraction(taskId, toConfirmPayload(values, includeSourceUrl)),
    onSuccess: (job) => {
      queryClient.setQueryData<ExtractionTask>(extractionKeys.detail(taskId), (task) => (task ? { ...task, jobId: job.id } : task))
      void queryClient.invalidateQueries({ queryKey: extractionKeys.pendingAll })
      toast.success(JOB_ADDED)
    },
    onError: (error) => {
      const failure = confirmFailureOf(error)
      if (failure === 'not-completed') toast.error(ADD_FAILED, { description: CONFIRM_NOT_COMPLETED })
      else if (failure === 'other') toast.error(ADD_FAILED, { description: describeError(error) })
    },
    onSettled: (_job, error) => {
      invalidateAfterJobAdded(queryClient)
      // A draft that is not finished (or was not found) may look different now.
      if (error) void queryClient.invalidateQueries({ queryKey: extractionKeys.detail(taskId) })
    },
  })
}
