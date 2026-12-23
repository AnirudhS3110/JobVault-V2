import { Info } from 'lucide-react'
import { useMemo, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { ADD_JOB, ADDING_JOB, LINK_NEEDED_HINT, MANUAL_TITLE, PASTE_A_LINK } from '@/features/extraction/extraction-copy'
import {
  audienceNotice,
  capturedToFormValues,
  limitedToPrivate,
  needsLink,
  withTaskAudience,
} from '@/features/extraction/draft-values'
import type { ExtractionTask } from '@/features/extraction/extraction-schemas'
import { InlineNotice } from '@/features/extraction/inline-notice'
import { JobForm } from '@/features/jobs/job-form'
import type { JobFormValues } from '@/features/jobs/job-form-schema'
import { emptyJobFormValues, sharedInCommunity } from '@/features/jobs/job-form-values'

interface ManualEntryProps {
  /** The link to start with (a site that could not be read), or empty. */
  url: string
  /** An extension task whose captured values fill the form and whose audience may limit visibility. */
  task?: ExtractionTask
  /** Already chosen in the form when the person came from a community. */
  community: string | null
  /** Why the person is here, when they were sent: one plain sentence, the server's own. */
  notice: string | null
  /** Buttons inside the notice, such as "Try again". */
  noticeActions?: ReactNode
  /** Between the notice and the form, such as the card to add a Gemini key. */
  beforeForm?: ReactNode
  /** Changes the second button's words, e.g. "Back to Pending posts". */
  secondaryLabel?: string
  onSubmit: (values: JobFormValues) => Promise<unknown>
  onPasteLink: () => void
}

/**
 * The job form for a posting typed in by hand, with the link filled in when there is one. Visibility starts unchosen,
 * unless the person came from a community or the post is limited on LinkedIn. Only the starting values choose the
 * fields: what is typed stays through every other change (a key saved, a task checked again).
 */
export function ManualEntry({
  url,
  task,
  community,
  notice,
  noticeActions,
  beforeForm,
  secondaryLabel,
  onSubmit,
  onPasteLink,
}: ManualEntryProps) {
  const initialValues = useMemo(() => {
    const base = task ? capturedToFormValues(task) : { ...emptyJobFormValues(), sourceUrl: url }
    return withTaskAudience(sharedInCommunity(base, community), task)
  }, [url, task, community])
  const privateOnly = task ? limitedToPrivate(task) : false
  const visibilityNotice = audienceNotice(task)
  const sourceUrlHelp = task && needsLink(task) ? LINK_NEEDED_HINT : undefined

  return (
    <section aria-labelledby="manual-title" className="flex flex-col gap-5">
      <h2 id="manual-title" className="text-xl font-semibold">
        {MANUAL_TITLE}
      </h2>
      {notice && <InlineNotice icon={Info} title={notice} actions={noticeActions} />}
      {beforeForm}
      <JobForm
        initialValues={initialValues}
        submitLabel={ADD_JOB}
        submittingLabel={ADDING_JOB}
        onSubmit={onSubmit}
        privateOnly={privateOnly}
        visibilityNotice={visibilityNotice}
        sourceUrlHelp={sourceUrlHelp}
        actions={
          <Button type="button" variant="ghost" onClick={onPasteLink}>
            {secondaryLabel ?? PASTE_A_LINK}
          </Button>
        }
      />
    </section>
  )
}
