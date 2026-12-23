import { useState } from 'react'
import { Info } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { PageHeader } from '@/components/shared/page-header'
import { useMarkAiKeyRequired } from '@/features/ai-key/use-ai-key'
import {
  ADD_JOB_DESCRIPTION,
  ADD_JOB_TITLE,
  MANUAL_DESCRIPTION,
  NOTHING_USABLE_SHARED,
  NOTHING_USABLE_SHARED_BODY,
} from '@/features/extraction/extraction-copy'
import { describeStartError, describeTaskFailure, problemOf } from '@/features/extraction/extraction-failures'
import { InlineNotice } from '@/features/extraction/inline-notice'
import { LinkStep } from '@/features/extraction/link-step'
import { ManualEntry } from '@/features/extraction/manual-entry'
import { TaskStep } from '@/features/extraction/task-step'
import { useAddJobParams } from '@/features/extraction/use-add-job-params'
import { useCreateJob } from '@/features/extraction/use-create-job'
import { useStartExtraction } from '@/features/extraction/use-start-extraction'
import type { JobFormValues } from '@/features/jobs/job-form-schema'

/**
 * Add a job: paste a link (read by the worker with the person's Gemini key, reviewed here, then confirmed) or enter it
 * by hand. Which of those is on screen lives in the address (`?task=`, `?mode=manual&url=`), so a reload and the back
 * button keep it.
 */
export function AddJobPage() {
  const { view, community, notice, shareFailed, openLink, openTask, openManual } = useAddJobParams()
  const start = useStartExtraction()
  const createJob = useCreateJob()
  const markKeyRequired = useMarkAiKeyRequired()
  const navigate = useNavigate()
  const addressLink = view.kind === 'link' ? view.link : null
  const [linkDraft, setLinkDraft] = useState(addressLink ?? '')
  const [lastAddressLink, setLastAddressLink] = useState(addressLink)
  const startFailure = start.isError ? describeStartError(start.error) : null

  // A shared link (or a change to it in the address) fills the box, but it is never submitted by itself.
  if (lastAddressLink !== addressLink) {
    setLastAddressLink(addressLink)
    // No link in the address leaves the box alone: Back from a task still shows what the person typed.
    if (addressLink) setLinkDraft(addressLink)
  }

  /**
   * A restricted site is not an error: no task exists, so the person goes straight to the form with the link filled in.
   * A missing key is not one either: the card to add it takes the place of the link box, and the link stays.
   */
  const begin = (url: string) => {
    setLinkDraft(url)
    start.mutate(url, {
      onSuccess: (task) => openTask(task.id),
      onError: (error) => {
        const failure = describeStartError(error)
        if (failure.kind === 'restricted') openManual(url, describeTaskFailure({ code: 'SITE_RESTRICTED', message: failure.message }).message)
        if (failure.kind === 'key-required') void markKeyRequired()
      },
    })
  }
  const goLink = () => {
    start.reset()
    setLinkDraft('')
    openLink()
  }
  const goManual = (url: string) => {
    start.reset()
    openManual(url)
  }
  const changeLink = (url: string) => {
    setLinkDraft(url)
    start.reset()
  }
  const addByHand = async (values: JobFormValues) => {
    const job = await createJob.mutateAsync(values)
    await navigate(`/jobs/${job.id}`, { replace: true })
  }

  return (
    <>
      <PageHeader title={ADD_JOB_TITLE} description={view.kind === 'link' ? ADD_JOB_DESCRIPTION : view.kind === 'manual' ? MANUAL_DESCRIPTION : undefined} />
      {view.kind === 'link' && (
        <>
          {shareFailed && (
            <div className="mb-4 max-w-2xl">
              <InlineNotice icon={Info} title={NOTHING_USABLE_SHARED}>
                {NOTHING_USABLE_SHARED_BODY}
              </InlineNotice>
            </div>
          )}
          <LinkStep
            linkDraft={linkDraft}
            onLinkChange={changeLink}
            onSubmit={begin}
            isSubmitting={start.isPending}
            serverError={startFailure?.kind === 'field' ? startFailure.message : undefined}
            problem={problemOf(startFailure)}
            onRetry={() => start.variables && begin(start.variables)}
            onEnterByHand={goManual}
          />
        </>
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
          onAddByHand={(values) => createJob.mutateAsync(values)}
        />
      )}
      {view.kind === 'manual' && <ManualEntry url={view.url} community={community} notice={notice} onSubmit={addByHand} onPasteLink={goLink} />}
    </>
  )
}
