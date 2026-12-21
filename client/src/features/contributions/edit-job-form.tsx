import { useEffect, useMemo, useState } from 'react'
import { Link, useBlocker } from 'react-router-dom'
import { ConfirmDialog } from '@/components/shared/confirm-dialog'
import { Button } from '@/components/ui/button'
import {
  DISCARD_CHANGES,
  DISCARD_DESCRIPTION,
  DISCARD_TITLE,
  JOB_UPDATED,
  KEEP_EDITING,
  SAVE_CHANGES,
  SAVING_CHANGES,
  VIEW_JOB,
} from '@/features/contributions/contributions-copy'
import { useAsyncConfirm } from '@/features/contributions/use-async-confirm'
import { useUpdateJob } from '@/features/contributions/use-update-job'
import { VisibilityConfirmDialog } from '@/features/contributions/visibility-confirm-dialog'
import { JobForm } from '@/features/jobs/job-form'
import type { JobFormValues } from '@/features/jobs/job-form-schema'
import { changedFields, hasChanges, toFormValues } from '@/features/jobs/job-form-values'
import type { Job } from '@/features/jobs/job-schemas'
import type { Visibility } from '@/types/visibility'

/**
 * The form of the edit page, for a job the person owns. Only the fields that changed are sent. Changing who can see
 * the job asks first, in the same words as the buttons on the list. Leaving the page with unsaved edits asks first,
 * both inside the app (the router) and when the tab is closed or reloaded (the browser).
 */
export function EditJobForm({ job }: { job: Job }) {
  const update = useUpdateJob(job.id)
  const visibilityQuestion = useAsyncConfirm<Visibility>()
  const [dirty, setDirty] = useState(false)
  const initialValues = useMemo(() => toFormValues(job), [job])

  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname)
  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  const save = async (values: JobFormValues) => {
    const changes = changedFields(values, job)
    if (!hasChanges(changes)) return
    await update.mutateAsync({ changes, message: JOB_UPDATED })
  }

  const confirmVisibility = (values: JobFormValues) => {
    const { visibility } = changedFields(values, job)
    // Choosing other communities for a job that is in some already is not a change of who can see jobs in general.
    return visibility && visibility !== job.visibility ? visibilityQuestion.ask(visibility) : Promise.resolve(true)
  }

  return (
    <>
      <JobForm
        initialValues={initialValues}
        submitLabel={SAVE_CHANGES}
        submittingLabel={SAVING_CHANGES}
        onSubmit={save}
        confirmBeforeSubmit={confirmVisibility}
        onDirtyChange={setDirty}
        requireChanges
        sharedIn={job.communities}
        actions={
          <Button asChild variant="outline">
            <Link to={`/jobs/${job.id}`}>{VIEW_JOB}</Link>
          </Button>
        }
      />
      <VisibilityConfirmDialog
        open={visibilityQuestion.open}
        onOpenChange={(open) => !open && visibilityQuestion.answer(false)}
        jobTitle={job.title}
        target={visibilityQuestion.detail ?? 'PRIVATE'}
        onConfirm={() => visibilityQuestion.answer(true)}
      />
      <ConfirmDialog
        open={blocker.state === 'blocked'}
        onOpenChange={(open) => !open && blocker.reset?.()}
        title={DISCARD_TITLE}
        description={DISCARD_DESCRIPTION}
        cancelLabel={KEEP_EDITING}
        confirmLabel={DISCARD_CHANGES}
        destructive
        onConfirm={() => blocker.proceed?.()}
      />
    </>
  )
}
