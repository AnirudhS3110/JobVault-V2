import { useNavigate } from 'react-router-dom'
import { PageHeader } from '@/components/shared/page-header'
import { AiKeyOffer } from '@/features/ai-key/ai-key-card'
import { ADD_JOB_DESCRIPTION, ADD_JOB_TITLE, MANUAL_DESCRIPTION, RESTRICTED_FALLBACK } from '@/features/extraction/extraction-copy'
import { describeStartError } from '@/features/extraction/extraction-failures'
import { ManualEntry } from '@/features/extraction/manual-entry'
import { StartProblem } from '@/features/extraction/start-problem'
import { TaskStep } from '@/features/extraction/task-step'
import { UrlForm } from '@/features/extraction/url-form'
import { useAddJobParams } from '@/features/extraction/use-add-job-params'
import { useCreateJob } from '@/features/extraction/use-create-job'
import { useStartExtraction } from '@/features/extraction/use-start-extraction'
import type { JobFormValues } from '@/features/jobs/job-form-schema'

/**
 * Add a job: paste a link (read by the worker, reviewed here, then confirmed) or enter it by hand. Which of those
 * is on screen lives in the address (`?task=`, `?mode=manual&url=`), so a reload and the back button keep it.
 */
export function AddJobPage() {
  const { view, community, notice, openLink, openTask, openManual } = useAddJobParams()
  const start = useStartExtraction()
  const createJob = useCreateJob()
  const navigate = useNavigate()
  const startFailure = start.isError ? describeStartError(start.error) : null

  /** A restricted site is not an error: no task exists, so the person goes straight to the form with the link filled in. */
  const begin = (url: string) => {
    start.mutate(url, {
      onSuccess: (task) => openTask(task.id),
      onError: (error) => {
        const failure = describeStartError(error)
        if (failure.kind === 'restricted') openManual(url, failure.message || RESTRICTED_FALLBACK)
      },
    })
  }
  const goLink = () => {
    start.reset()
    openLink()
  }
  const goManual = (url: string) => {
    start.reset()
    openManual(url)
  }
  const addByHand = async (values: JobFormValues) => {
    const job = await createJob.mutateAsync(values)
    await navigate(`/jobs/${job.id}`, { replace: true })
  }

  return (
    <>
      <PageHeader title={ADD_JOB_TITLE} description={view.kind === 'link' ? ADD_JOB_DESCRIPTION : view.kind === 'manual' ? MANUAL_DESCRIPTION : undefined} />
      {view.kind === 'link' && (
        <div className="flex flex-col gap-4">
          {startFailure && startFailure.kind !== 'field' && startFailure.kind !== 'restricted' && (
            <StartProblem
              problem={startFailure}
              onRetry={() => start.variables && begin(start.variables)}
              isRetrying={start.isPending}
              onEnterByHand={() => goManual(start.variables ?? '')}
              withManualAction={false}
            />
          )}
          <UrlForm
            onSubmit={begin}
            isSubmitting={start.isPending}
            serverError={startFailure?.kind === 'field' ? startFailure.message : undefined}
            onEdit={() => start.reset()}
            onEnterByHand={goManual}
          />
          <AiKeyOffer />
        </div>
      )}
      {view.kind === 'task' && (
        <TaskStep
          id={view.id}
          community={community}
          begin={begin}
          isStarting={start.isPending}
          startFailure={startFailure}
          onStartAgain={goLink}
          onEnterByHand={goManual}
        />
      )}
      {view.kind === 'manual' && <ManualEntry url={view.url} community={community} notice={notice} onSubmit={addByHand} onPasteLink={goLink} />}
    </>
  )
}
