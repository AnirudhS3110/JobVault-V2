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
import { DISCARD_DRAFT } from '@/features/resume/resume-copy'
import { mergeResumeDraft } from '@/features/resume/resume-draft'
import { ResumePanel } from '@/features/resume/resume-panel'
import { useClearResumeDraft, useResume } from '@/features/resume/use-resume'
import { describeError } from '@/lib/describe-error'

type View = 'loading' | 'error' | 'empty' | 'summary' | 'edit' | 'draft'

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
  const resumeQuery = useResume()
  const clearDraft = useClearResumeDraft()
  const [editing, setEditing] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [formTouched, setFormTouched] = useState(false)
  const [dismissedDraftKey, setDismissedDraftKey] = useState<string | null>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const editButtonRef = useRef<HTMLButtonElement>(null)

  const saved = preferences.data?.preferences ?? null
  const rawResume = resumeQuery.data?.available ? resumeQuery.data.resume : null
  const rawDraft = rawResume?.status === 'READY' ? rawResume.draft : null
  const draftKey = rawDraft && rawResume ? `${rawResume.uploadedAt}|${JSON.stringify(rawDraft)}` : null
  const activeDraft =
    preferences.data && rawDraft && draftKey && draftKey !== dismissedDraftKey ? rawDraft : null
  const draftOpen = Boolean(activeDraft && !editing && !formTouched)
  const draftWaiting = Boolean(activeDraft && !draftOpen)
  const draftState = draftOpen ? 'open' : draftWaiting ? 'waiting' : 'none'
  const baseView: View = !preferences.data ? (preferences.isError ? 'error' : 'loading') : saved ? (editing ? 'edit' : 'summary') : 'empty'
  const view: View = draftOpen ? 'draft' : baseView

  const previousViewRef = useRef<View>(view)
  useEffect(() => {
    const previous = previousViewRef.current
    previousViewRef.current = view
    if (previous === view) return
    if (previous === 'summary' && view === 'edit') {
      document.getElementById(JOB_PREFERENCES_FIELD_IDS.roles)?.focus()
    } else if (view === 'draft') {
      // A draft can open by itself. Move focus only when it was on something this view replaced (such as the "Review
      // draft" button), never away from the page heading on arrival or from another field in use.
      if (previous !== 'loading' && document.activeElement === document.body) {
        document.getElementById(JOB_PREFERENCES_FIELD_IDS.roles)?.focus()
      }
    } else if (view === 'summary' && (previous === 'edit' || previous === 'empty' || previous === 'draft')) {
      editButtonRef.current?.focus()
    } else if ((previous === 'summary' || previous === 'draft') && view === 'empty') {
      headingRef.current?.focus()
    }
  }, [view])

  const clearDraftAfterAction = () => {
    setDismissedDraftKey(draftKey)
    setEditing(false)
    setFormTouched(false)
    clearDraft.mutate(undefined)
  }

  const handleEdit = () => {
    setEditing(true)
    setFormTouched(false)
  }

  const handleCancelEdit = () => {
    setEditing(false)
    setFormTouched(Boolean(activeDraft))
  }

  const handleSaved = () => {
    setEditing(false)
    setFormTouched(Boolean(activeDraft))
  }

  const handleReviewDraft = () => {
    setEditing(false)
    setFormTouched(false)
  }

  return (
    <section aria-labelledby="job-preferences-title" className="mt-8 flex max-w-xl flex-col gap-4 rounded-lg border bg-card p-6 text-card-foreground">
      <h2 id="job-preferences-title" ref={headingRef} tabIndex={-1} className="text-xl font-semibold outline-none">
        {SECTION_TITLE}
      </h2>
      <ResumePanel
        draftState={draftState}
        onReviewDraft={handleReviewDraft}
        onResumeRead={() => setDismissedDraftKey(null)}
        onResumeRemoved={() => setDismissedDraftKey(null)}
      />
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
          onEdit={handleEdit}
          onRemove={() => setConfirming(true)}
        />
      ) : view === 'draft' && activeDraft ? (
        <JobPreferencesForm
          key="draft"
          initialValues={mergeResumeDraft(saved, activeDraft)}
          onSaved={clearDraftAfterAction}
          onCancel={clearDraftAfterAction}
          cancelLabel={DISCARD_DRAFT}
        />
      ) : (
        <>
          {view === 'empty' && <p className="text-sm text-muted-foreground">{INTRO}</p>}
          <JobPreferencesForm
            key={view}
            initialValues={view === 'edit' && saved ? toJobPreferencesFormValues(saved) : undefined}
            onSaved={handleSaved}
            onCancel={view === 'edit' ? handleCancelEdit : undefined}
            onUserEdit={() => setFormTouched(true)}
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
