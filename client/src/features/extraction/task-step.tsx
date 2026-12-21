import { useNavigate } from 'react-router-dom'
import { ErrorState } from '@/components/shared/error-state'
import { LoadingSkeleton } from '@/components/shared/loading-skeleton'
import { AlreadyAdded, DeletedDraft, ExpiredDraft } from '@/features/extraction/draft-states'
import { FailedTask } from '@/features/extraction/failed-task'
import { problemOf, type StartFailure } from '@/features/extraction/extraction-failures'
import { ExtractionProgress } from '@/features/extraction/extraction-progress'
import { LOADING_TASK_LABEL, LOST_CONTACT, TASK_ERROR_TITLE } from '@/features/extraction/extraction-copy'
import { isExtractionId } from '@/features/extraction/add-job-api'
import { ReviewDraft } from '@/features/extraction/review-draft'
import { confirmFailureOf, useConfirmExtraction } from '@/features/extraction/use-confirm-extraction'
import { useExtractionTask } from '@/features/extraction/use-extraction-task'
import type { JobFormValues } from '@/features/jobs/job-form-schema'
import { isApiError } from '@/services/api-error'

interface TaskStepProps {
  id: string
  /** The community to share the job in, when the person came from one. */
  community: string | null
  /** Starts reading a link (used by "Try again"). */
  begin: (url: string) => void
  isStarting: boolean
  /** Why starting again failed, when it did. */
  startFailure: StartFailure | null
  onStartAgain: () => void
  onEnterByHand: (url: string) => void
  /** Saves the job typed into the form of a task that could not be read (`POST /api/jobs`). */
  onAddByHand: (values: JobFormValues) => Promise<unknown>
}

/** One task, in whatever state it is: loading, running, failed (the manual form), finished (review) or already saved. */
export function TaskStep({ id, community, begin, isStarting, startFailure, onStartAgain, onEnterByHand, onAddByHand }: TaskStepProps) {
  const navigate = useNavigate()
  const task = useExtractionTask(id)
  const confirm = useConfirmExtraction(id)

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
  const addDraft = async (values: JobFormValues) => {
    const job = await confirm.mutateAsync(values)
    await navigate(`/jobs/${job.id}`, { replace: true })
  }

  if (data.status === 'FAILED') {
    return (
      <FailedTask
        task={data}
        community={community}
        keyRequired={startFailure?.kind === 'key-required'}
        problem={problemOf(startFailure)}
        isRetrying={isStarting}
        onRetry={() => begin(data.sourceUrl)}
        onPasteLink={onStartAgain}
        onSubmit={onAddByHand}
      />
    )
  }
  if (data.status === 'COMPLETED') {
    if (data.jobId && !confirm.isSuccess) return <AlreadyAdded jobId={data.jobId} />
    return <ReviewDraft task={data} community={community} onSubmit={addDraft} onUseAnotherLink={onStartAgain} />
  }
  return <ExtractionProgress task={data} lostContact={task.isError ? LOST_CONTACT : undefined} onEnterByHand={() => onEnterByHand(data.sourceUrl)} />
}
