import { useNavigate } from 'react-router-dom'
import { ErrorState } from '@/components/shared/error-state'
import { LoadingSkeleton } from '@/components/shared/loading-skeleton'
import { AlreadyAdded, DeletedDraft, ExpiredDraft } from '@/features/extraction/draft-states'
import { ExtractionFailure } from '@/features/extraction/extraction-failure'
import { describeTaskFailure, type StartFailure } from '@/features/extraction/extraction-failures'
import { ExtractionProgress } from '@/features/extraction/extraction-progress'
import { LOADING_TASK_LABEL, LOST_CONTACT, TASK_ERROR_TITLE } from '@/features/extraction/extraction-copy'
import { isExtractionId } from '@/features/extraction/add-job-api'
import { ReviewDraft } from '@/features/extraction/review-draft'
import { StartProblem } from '@/features/extraction/start-problem'
import { confirmFailureOf, useConfirmExtraction } from '@/features/extraction/use-confirm-extraction'
import { useExtractionTask } from '@/features/extraction/use-extraction-task'
import type { JobFormValues } from '@/features/jobs/job-form-schema'
import { isApiError } from '@/services/api-error'

interface TaskStepProps {
  id: string
  /** The community to share the job in, when the person came from one. */
  community: string | null
  /** Starts reading a link (used by "Try again" and "Read again with AI"). */
  begin: (url: string) => void
  isStarting: boolean
  /** Why starting again failed, when it did. */
  startFailure: StartFailure | null
  onStartAgain: () => void
  onEnterByHand: (url: string) => void
}

/** One task, in whatever state it is: loading, running, failed, finished (review) or already saved. */
export function TaskStep({ id, community, begin, isStarting, startFailure, onStartAgain, onEnterByHand }: TaskStepProps) {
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
      <div className="flex flex-col gap-4">
        {startFailure && startFailure.kind !== 'field' && startFailure.kind !== 'restricted' && (
          <StartProblem problem={startFailure} onRetry={() => begin(data.sourceUrl)} isRetrying={isStarting} onEnterByHand={() => onEnterByHand(data.sourceUrl)} />
        )}
        <ExtractionFailure
          info={describeTaskFailure(data.error)}
          onRetry={() => begin(data.sourceUrl)}
          isRetrying={isStarting}
          onAnotherLink={onStartAgain}
          onEnterByHand={() => onEnterByHand(data.sourceUrl)}
        />
      </div>
    )
  }
  if (data.status === 'COMPLETED') {
    if (data.jobId && !confirm.isSuccess) return <AlreadyAdded jobId={data.jobId} />
    return (
      <div className="flex flex-col gap-4">
        {startFailure && startFailure.kind !== 'field' && startFailure.kind !== 'restricted' && (
          <StartProblem problem={startFailure} onRetry={() => begin(data.sourceUrl)} isRetrying={isStarting} onEnterByHand={() => onEnterByHand(data.sourceUrl)} withManualAction={false} />
        )}
        <ReviewDraft task={data} community={community} onSubmit={addDraft} onUseAnotherLink={onStartAgain} onReadAgain={() => begin(data.sourceUrl)} isStarting={isStarting} />
      </div>
    )
  }
  return <ExtractionProgress task={data} lostContact={task.isError ? LOST_CONTACT : undefined} onEnterByHand={() => onEnterByHand(data.sourceUrl)} />
}
