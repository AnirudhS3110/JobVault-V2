import { useId, useState, type RefObject } from 'react'
import { ConfirmDialog } from '@/components/shared/confirm-dialog'
import { unavailableNotice } from '@/features/applications/application-labels'
import { UnavailableJobNotice } from '@/features/applications/unavailable-job-notice'
import type { DeletionReason } from '@/features/contributions/contributions-api'
import {
  DELETE_CHOICES_LABEL,
  DELETE_CONFIRM_FAKE,
  DELETE_CONFIRM_NONE,
  DELETE_CONFIRM_PRIVATE,
  DELETE_CONFIRM_REMOVE,
  DELETE_DESCRIPTION,
  DELETE_OPTION_FAKE,
  DELETE_OPTION_FAKE_HELP,
  DELETE_OPTION_PRIVATE,
  DELETE_OPTION_PRIVATE_HELP,
  DELETE_OPTION_REMOVE,
  DELETE_OPTION_REMOVE_HELP,
  DELETE_PREVIEW_HEADING,
  MADE_PRIVATE,
  VISIBILITY_FAILED,
  deleteTitle,
} from '@/features/contributions/contributions-copy'
import { useDeleteJob } from '@/features/contributions/use-delete-job'
import { useUpdateJob } from '@/features/contributions/use-update-job'
import type { Job } from '@/features/jobs/job-schemas'

type Choice = 'PRIVATE' | DeletionReason

/** What the tracker shows to people who track the job, for each way of taking it down. */
function trackerNotice(choice: Choice) {
  if (choice === 'PRIVATE') return unavailableNotice({ availability: { state: 'HIDDEN_BY_POSTER', reason: null } })
  return unavailableNotice({ availability: { state: 'REMOVED', reason: choice } })
}

const CONFIRM_LABELS: Record<Choice, string> = {
  PRIVATE: DELETE_CONFIRM_PRIVATE,
  REMOVED_BY_CREATOR: DELETE_CONFIRM_REMOVE,
  FAKE_OR_MISLEADING: DELETE_CONFIRM_FAKE,
}

interface DeleteJobDialogProps {
  job: Pick<Job, 'id' | 'title' | 'visibility'>
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Runs once the job is gone (not for "make private", which keeps it). */
  onDeleted?: () => void
  /** What had the focus when the question was asked, for example the "more actions" button of a menu. */
  returnFocusRef?: RefObject<HTMLElement | null>
}

/**
 * One question with three answers: make it private (nothing is deleted), remove it, or remove it as fake or
 * misleading. Nothing is chosen at first. Under the choices is exactly what people who track the job will see, in the
 * tracker's own words, so the creator knows the effect before confirming. A job that is already private is not offered
 * "make private". The people tracking a job are not counted: the API does not say how many there are.
 */
export function DeleteJobDialog({ job, open, onOpenChange, onDeleted, returnFocusRef }: DeleteJobDialogProps) {
  const groupId = useId()
  const [choice, setChoice] = useState<Choice | null>(null)
  const update = useUpdateJob(job.id)
  const remove = useDeleteJob()
  const isPending = update.isPending || remove.isPending

  const options: { value: Choice; label: string; help: string }[] = [
    ...(job.visibility !== 'PRIVATE' ? [{ value: 'PRIVATE' as const, label: DELETE_OPTION_PRIVATE, help: DELETE_OPTION_PRIVATE_HELP }] : []),
    { value: 'REMOVED_BY_CREATOR', label: DELETE_OPTION_REMOVE, help: DELETE_OPTION_REMOVE_HELP },
    { value: 'FAKE_OR_MISLEADING', label: DELETE_OPTION_FAKE, help: DELETE_OPTION_FAKE_HELP },
  ]
  const notice = choice ? trackerNotice(choice) : null

  const close = () => {
    setChoice(null)
    onOpenChange(false)
  }

  const confirm = () => {
    if (choice === null) return
    if (choice === 'PRIVATE') {
      update.mutate({ changes: { visibility: 'PRIVATE' }, message: MADE_PRIVATE, failure: VISIBILITY_FAILED }, { onSuccess: close })
      return
    }
    remove.mutate(
      { id: job.id, reason: choice },
      {
        onSuccess: () => {
          close()
          onDeleted?.()
        },
      },
    )
  }

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(next) => (next ? onOpenChange(true) : close())}
      title={deleteTitle(job.title)}
      description={DELETE_DESCRIPTION}
      confirmLabel={choice ? CONFIRM_LABELS[choice] : DELETE_CONFIRM_NONE}
      confirmDisabled={choice === null}
      destructive={choice !== null && choice !== 'PRIVATE'}
      isPending={isPending}
      onConfirm={confirm}
      returnFocusRef={returnFocusRef}
      wide
    >
      <fieldset className="flex flex-col gap-2" disabled={isPending}>
        <legend className="sr-only">{DELETE_CHOICES_LABEL}</legend>
        {options.map((option) => (
          <label
            key={option.value}
            className="flex cursor-pointer items-start gap-3 rounded-lg border border-border px-3 py-2.5 has-[:checked]:border-primary has-[:checked]:bg-primary/5 has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50"
          >
            <input
              type="radio"
              name={groupId}
              value={option.value}
              checked={choice === option.value}
              onChange={() => setChoice(option.value)}
              className="mt-1 size-4 shrink-0 accent-primary max-lg:size-6"
            />
            <span className="flex flex-col gap-0.5">
              <span className="text-sm font-medium">{option.label}</span>
              <span className="text-xs text-muted-foreground">{option.help}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <div aria-live="polite" className="flex flex-col gap-1.5">
        {notice && (
          <>
            <p className="text-xs text-muted-foreground">{DELETE_PREVIEW_HEADING}</p>
            <UnavailableJobNotice notice={notice} variant="sheet" />
          </>
        )}
      </div>
    </ConfirmDialog>
  )
}
