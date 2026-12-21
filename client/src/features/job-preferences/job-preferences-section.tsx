import { TriangleAlert } from 'lucide-react'
import { useEffect, useRef, useState, type RefObject } from 'react'
import { ConfirmDialog } from '@/components/shared/confirm-dialog'
import { LoadingSkeleton } from '@/components/shared/loading-skeleton'
import { Button } from '@/components/ui/button'
import type { JobPreferences } from '@/features/job-preferences/job-preferences-api'
import {
  EDIT,
  FIELD_LABELS,
  INTRO,
  JOB_TYPE_LABELS,
  LOADING,
  LOAD_FAILED,
  REMOVE,
  REMOVE_BODY,
  REMOVE_TITLE,
  SECTION_TITLE,
  TRY_AGAIN,
  yearsLabel,
} from '@/features/job-preferences/job-preferences-copy'
import { JobPreferencesForm } from '@/features/job-preferences/job-preferences-form'
import { JOB_PREFERENCES_FIELD_IDS } from '@/features/job-preferences/job-preferences-ids'
import { toJobPreferencesFormValues } from '@/features/job-preferences/job-preferences-schema'
import { useDeleteJobPreferences, useJobPreferences } from '@/features/job-preferences/use-job-preferences'
import { InlineNotice } from '@/features/extraction/inline-notice'
import { describeError } from '@/lib/describe-error'

type View = 'loading' | 'error' | 'empty' | 'summary' | 'edit'

function summaryRows(preferences: JobPreferences): { label: string; value: string }[] {
  const rows: { label: string; value: string }[] = []
  if (preferences.roles.length > 0) rows.push({ label: FIELD_LABELS.roles, value: preferences.roles.join(', ') })
  if (preferences.skills.length > 0) rows.push({ label: FIELD_LABELS.skills, value: preferences.skills.join(', ') })
  if (preferences.experienceYears !== null) {
    rows.push({ label: FIELD_LABELS.experienceYears, value: yearsLabel(preferences.experienceYears) })
  }
  if (preferences.summary) rows.push({ label: FIELD_LABELS.summary, value: preferences.summary })
  if (preferences.locations.length > 0) rows.push({ label: FIELD_LABELS.locations, value: preferences.locations.join(', ') })
  if (preferences.jobTypes.length > 0) {
    rows.push({ label: FIELD_LABELS.jobTypes, value: preferences.jobTypes.map((type) => JOB_TYPE_LABELS[type]).join(', ') })
  }
  return rows
}

function SavedPreferences({
  preferences,
  editButtonRef,
  onEdit,
  onRemove,
}: {
  preferences: JobPreferences
  editButtonRef: RefObject<HTMLButtonElement | null>
  onEdit: () => void
  onRemove: () => void
}) {
  return (
    <div className="flex flex-col gap-4">
      <dl className="flex flex-col gap-3">
        {summaryRows(preferences).map(({ label, value }) => (
          <div key={label} className="flex flex-col gap-0.5 sm:grid sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-3">
            <dt className="text-sm font-medium text-muted-foreground">{label}</dt>
            <dd className="min-w-0 text-sm break-words whitespace-pre-line">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap gap-2">
        <Button ref={editButtonRef} type="button" variant="outline" onClick={onEdit}>
          {EDIT}
        </Button>
        <Button type="button" variant="outline" onClick={onRemove}>
          {REMOVE}
        </Button>
      </div>
    </div>
  )
}

/** The person's job preferences on the profile page: read the summary, edit it, or remove it. */
export function JobPreferencesSection() {
  const preferences = useJobPreferences()
  const remove = useDeleteJobPreferences()
  const [editing, setEditing] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const editButtonRef = useRef<HTMLButtonElement>(null)
  const saved = preferences.data?.preferences ?? null
  const view: View = !preferences.data ? (preferences.isError ? 'error' : 'loading') : saved ? (editing ? 'edit' : 'summary') : 'empty'

  const previousViewRef = useRef<View>(view)
  useEffect(() => {
    const previous = previousViewRef.current
    previousViewRef.current = view
    if (previous === view) return
    if (previous === 'summary' && view === 'edit') {
      document.getElementById(JOB_PREFERENCES_FIELD_IDS.roles)?.focus()
    } else if (view === 'summary' && (previous === 'edit' || previous === 'empty')) {
      editButtonRef.current?.focus()
    } else if (previous === 'summary' && view === 'empty') {
      headingRef.current?.focus()
    }
  }, [view])

  return (
    <section aria-labelledby="job-preferences-title" className="mt-8 flex max-w-xl flex-col gap-4 rounded-lg border bg-card p-6 text-card-foreground">
      <h2 id="job-preferences-title" ref={headingRef} tabIndex={-1} className="text-xl font-semibold outline-none">
        {SECTION_TITLE}
      </h2>
      {view === 'loading' ? (
        <LoadingSkeleton label={LOADING} count={2} />
      ) : view === 'error' ? (
        <InlineNotice
          icon={TriangleAlert}
          role="alert"
          tone="warning"
          title={LOAD_FAILED}
          actions={
            <Button type="button" variant="outline" disabled={preferences.isFetching} onClick={() => void preferences.refetch()}>
              {TRY_AGAIN}
            </Button>
          }
        >
          {describeError(preferences.error)}
        </InlineNotice>
      ) : view === 'summary' && saved ? (
        <SavedPreferences
          preferences={saved}
          editButtonRef={editButtonRef}
          onEdit={() => setEditing(true)}
          onRemove={() => setConfirming(true)}
        />
      ) : (
        <>
          {view === 'empty' && <p className="text-sm text-muted-foreground">{INTRO}</p>}
          <JobPreferencesForm
            initialValues={view === 'edit' && saved ? toJobPreferencesFormValues(saved) : undefined}
            onSaved={() => setEditing(false)}
            onCancel={view === 'edit' ? () => setEditing(false) : undefined}
          />
        </>
      )}
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={REMOVE_TITLE}
        description={REMOVE_BODY}
        confirmLabel={REMOVE}
        destructive
        isPending={remove.isPending}
        onConfirm={() => remove.mutate(undefined, { onSuccess: () => setConfirming(false) })}
        // The button that opened the question is gone once the preferences are removed.
        returnFocusRef={headingRef}
      />
    </section>
  )
}
