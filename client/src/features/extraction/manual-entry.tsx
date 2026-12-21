import { Info } from 'lucide-react'
import { useMemo } from 'react'
import { Button } from '@/components/ui/button'
import { ADD_JOB, ADDING_JOB, MANUAL_TITLE, PASTE_A_LINK } from '@/features/extraction/extraction-copy'
import { InlineNotice } from '@/features/extraction/inline-notice'
import { JobForm } from '@/features/jobs/job-form'
import type { JobFormValues } from '@/features/jobs/job-form-schema'
import { emptyJobFormValues, sharedInCommunity } from '@/features/jobs/job-form-values'

interface ManualEntryProps {
  /** The link to start with (a site that could not be read), or empty. */
  url: string
  /** Already chosen in the form when the person came from a community. */
  community: string | null
  /** Why the person is here, when they were sent: the restricted-site sentence. Plain text. */
  notice: string | null
  onSubmit: (values: JobFormValues) => Promise<unknown>
  onPasteLink: () => void
}

/** The job form for a posting typed in by hand, with the link filled in when there is one. Visibility starts unchosen, unless the person came from a community. */
export function ManualEntry({ url, community, notice, onSubmit, onPasteLink }: ManualEntryProps) {
  const initialValues = useMemo(() => sharedInCommunity({ ...emptyJobFormValues(), sourceUrl: url }, community), [url, community])

  return (
    <section aria-labelledby="manual-title" className="flex flex-col gap-5">
      <h2 id="manual-title" className="text-xl font-semibold">
        {MANUAL_TITLE}
      </h2>
      {notice && <InlineNotice icon={Info} title={notice} />}
      <JobForm
        initialValues={initialValues}
        submitLabel={ADD_JOB}
        submittingLabel={ADDING_JOB}
        onSubmit={onSubmit}
        actions={
          <Button type="button" variant="ghost" onClick={onPasteLink}>
            {PASTE_A_LINK}
          </Button>
        }
      />
    </section>
  )
}
