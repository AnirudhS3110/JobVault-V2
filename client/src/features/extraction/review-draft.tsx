import { Info, Sparkles } from 'lucide-react'
import { useMemo } from 'react'
import { Button } from '@/components/ui/button'
import { AiRetryOffer } from '@/features/extraction/ai-retry-offer'
import { draftToFormValues, missingRequiredLabels, usedAi } from '@/features/extraction/draft-values'
import {
  ADD_JOB,
  ADDING_JOB,
  AI_NOTICE_BODY,
  AI_NOTICE_TITLE,
  missingNotice,
  REVIEW_TITLE,
  reviewDescription,
  USE_ANOTHER_LINK,
} from '@/features/extraction/extraction-copy'
import type { ExtractionTask } from '@/features/extraction/extraction-schemas'
import { InlineNotice } from '@/features/extraction/inline-notice'
import { JobForm } from '@/features/jobs/job-form'
import type { JobFormValues } from '@/features/jobs/job-form-schema'
import { sharedInCommunity } from '@/features/jobs/job-form-values'
import { parseWebUrl } from '@/lib/web-url'

interface ReviewDraftProps {
  task: ExtractionTask
  /** Already chosen in the form when the person came from a community. */
  community: string | null
  /** Saves the checked values as a job. A `VALIDATION_ERROR` it throws is shown by the form next to the fields. */
  onSubmit: (values: JobFormValues) => Promise<unknown>
  onUseAnotherLink: () => void
  /** Reads the same link again, once the person has added a key for AI help. */
  onReadAgain: () => void
  isStarting: boolean
}

/**
 * What the page said, in the shared job form, for the person to check. Fields the page did not state stay empty and
 * the visibility stays unchosen: the form refuses to save until one is picked (docs/DECISIONS.md J4). The exception is
 * a person who came from a community to share a job there.
 */
export function ReviewDraft({ task, community, onSubmit, onUseAnotherLink, onReadAgain, isStarting }: ReviewDraftProps) {
  const initialValues = useMemo(() => sharedInCommunity(draftToFormValues(task), community), [task, community])
  const missing = missingRequiredLabels(task)
  const host = parseWebUrl(task.sourceUrl)?.host ?? task.sourceUrl

  return (
    <section aria-labelledby="review-title" className="flex flex-col gap-5">
      <div className="flex max-w-2xl flex-col gap-1">
        <h2 id="review-title" className="text-xl font-semibold">
          {REVIEW_TITLE}
        </h2>
        <p className="text-muted-foreground [overflow-wrap:anywhere]">{reviewDescription(host)}</p>
      </div>
      {usedAi(task) && (
        <InlineNotice icon={Sparkles} title={AI_NOTICE_TITLE}>
          {AI_NOTICE_BODY}
        </InlineNotice>
      )}
      {missing.length > 0 && (
        <InlineNotice icon={Info} title={missingNotice(missing)} />
      )}
      {missing.length > 0 && !usedAi(task) && <AiRetryOffer task={task} onReadAgain={onReadAgain} isStarting={isStarting} />}
      <JobForm
        initialValues={initialValues}
        submitLabel={ADD_JOB}
        submittingLabel={ADDING_JOB}
        onSubmit={onSubmit}
        actions={
          <Button type="button" variant="ghost" onClick={onUseAnotherLink}>
            {USE_ANOTHER_LINK}
          </Button>
        }
      />
    </section>
  )
}
