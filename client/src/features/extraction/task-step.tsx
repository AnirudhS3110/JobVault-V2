import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useNavigate } from 'react-router-dom'
import { ErrorState } from '@/components/shared/error-state'
import { LoadingSkeleton } from '@/components/shared/loading-skeleton'
import { dismissExtraction, extractionKeys, isExtractionId, retryExtraction } from '@/features/extraction/add-job-api'
import { AlreadyAdded, DeletedDraft, ExpiredDraft } from '@/features/extraction/draft-states'
import { FailedTask } from '@/features/extraction/failed-task'
import {
  BACK_TO_PENDING,
  DISMISS_FAILED,
  LOADING_TASK_LABEL,
  LOST_CONTACT,
  RETRY_FAILED,
  TASK_ERROR_TITLE,
} from '@/features/extraction/extraction-copy'
import { problemOf, type StartFailure } from '@/features/extraction/extraction-failures'
import { ExtractionProgress } from '@/features/extraction/extraction-progress'
import { ReviewDraft } from '@/features/extraction/review-draft'
import { confirmFailureOf, useConfirmExtraction } from '@/features/extraction/use-confirm-extraction'
import { useExtractionTask } from '@/features/extraction/use-extraction-task'
import type { ExtractionTask } from '@/features/extraction/extraction-schemas'
import type { JobFormValues } from '@/features/jobs/job-form-schema'
import type { Job } from '@/features/jobs/job-schemas'
import { describeError } from '@/lib/describe-error'
import { isApiError } from '@/services/api-error'

interface TaskStepProps {
  id: string
  /** The community to share the job in, when the person came from one. */
  community: string | null
  /** Starts reading a link (used by "Try again" for a pasted link). */
  begin: (url: string) => void
  isStarting: boolean
  /** Why starting again failed, when it did. */
  startFailure: StartFailure | null
  onStartAgain: () => void
  onEnterByHand: (url: string) => void
  /** Saves the job typed into the form of a task that could not be read (`POST /api/jobs`). */
  onAddByHand: (values: JobFormValues) => Promise<Job>
}

/** One task, in whatever state it is: loading, running, failed (the manual form), finished (review) or already saved. */
export function TaskStep({ id, community, begin, isStarting, startFailure, onStartAgain, onEnterByHand, onAddByHand }: TaskStepProps) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const task = useExtractionTask(id)
  const confirm = useConfirmExtraction(id, task.data?.sourceUrl === null)
  const retry = useMutation({
    mutationFn: () => retryExtraction(id),
    onSuccess: (updated: ExtractionTask) => {
      queryClient.setQueryData<ExtractionTask>(extractionKeys.detail(id), updated)
      void queryClient.invalidateQueries({ queryKey: extractionKeys.pendingAll })
    },
    onError: (error) => {
      toast.error(RETRY_FAILED, { description: describeError(error) })
    },
  })

  const startAgain = { onStartAgain, onEnterByHand: () => onEnterByHand('') }
  const confirmFailure = confirm.isError ? confirmFailureOf(confirm.error) : null
  const gone = !isExtractionId(id) || (task.isError && isApiError(task.error) && task.error.status === 404) || confirmFailure === 'expired'

  if (gone) return <ExpiredDraft {...startAgain} />
  if (confirmFailure === 'deleted') return <DeletedDraft {...startAgain} />
  if (task.isError && !task.data) {
    return <ErrorState error={task.error} title={TASK_ERROR_TITLE} onRetry={() => void task.refetch()} isRetrying={task.isFetching} />
  }
  if (!task.data) return <LoadingSkeleton label={LOADING_TASK_LABEL} count={3} />

  const data = task.data
  const fromExtension = data.origin === 'EXTENSION'
  const backToPending = () => navigate('/pending')
  const secondaryLabel = fromExtension ? BACK_TO_PENDING : undefined
  const addDraft = async (values: JobFormValues) => {
    const job = await confirm.mutateAsync(values)
    if (fromExtension) {
      await navigate('/pending', { replace: true })
    } else {
      await navigate(`/jobs/${job.id}`, { replace: true })
    }
  }

  const addByHand = async (values: JobFormValues) => {
    const job = await onAddByHand(values)
    if (fromExtension) {
      try {
        await dismissExtraction(id)
        void queryClient.invalidateQueries({ queryKey: extractionKeys.pendingAll })
      } catch (error) {
        // The job is already added; the post just stays on Pending posts for the person to remove.
        toast.error(DISMISS_FAILED, { description: describeError(error) })
      }
      await navigate('/pending', { replace: true })
    } else {
      await navigate(`/jobs/${job.id}`, { replace: true })
    }
  }

  if (data.status === 'FAILED') {
    return (
      <FailedTask
        task={data}
        community={community}
        keyRequired={startFailure?.kind === 'key-required'}
        problem={problemOf(startFailure)}
        isRetrying={fromExtension ? retry.isPending : isStarting}
        onRetry={() => {
          if (fromExtension) {
            retry.mutate()
          } else {
            begin(data.sourceUrl ?? '')
          }
        }}
        onPasteLink={fromExtension ? backToPending : onStartAgain}
        onSubmit={addByHand}
        secondaryLabel={secondaryLabel}
      />
    )
  }
  if (data.status === 'COMPLETED') {
    if (data.jobId && !confirm.isSuccess) return <AlreadyAdded jobId={data.jobId} />
    return (
      <ReviewDraft
        task={data}
        community={community}
        onSubmit={addDraft}
        onUseAnotherLink={fromExtension ? backToPending : onStartAgain}
        secondaryLabel={secondaryLabel}
      />
    )
  }
  return (
    <ExtractionProgress
      task={data}
      lostContact={task.isError ? LOST_CONTACT : undefined}
      onEnterByHand={() => onEnterByHand(data.sourceUrl ?? '')}
    />
  )
}
