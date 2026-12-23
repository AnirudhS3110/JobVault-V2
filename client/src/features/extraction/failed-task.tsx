import { Button } from '@/components/ui/button'
import { AiKeyCard } from '@/features/ai-key/ai-key-card'
import { useAiKey } from '@/features/ai-key/use-ai-key'
import { TRY_AGAIN } from '@/features/extraction/extraction-copy'
import { describeTaskFailure, type Problem } from '@/features/extraction/extraction-failures'
import type { ExtractionTask } from '@/features/extraction/extraction-schemas'
import { ManualEntry } from '@/features/extraction/manual-entry'
import { StartProblem } from '@/features/extraction/start-problem'
import type { JobFormValues } from '@/features/jobs/job-form-schema'

interface FailedTaskProps {
  task: ExtractionTask
  community: string | null
  /** Starting again was refused for want of a key (409), whatever the task's own error was. */
  keyRequired: boolean
  /** Why starting again failed, when it did (the limit, the reader being down). */
  problem: Problem | null
  isRetrying: boolean
  onRetry: () => void
  onPasteLink: () => void
  onSubmit: (values: JobFormValues) => Promise<unknown>
  secondaryLabel?: string
}

/**
 * A task that ended without a draft. Not an error screen: a page that cannot be read is an expected outcome, so the
 * server's one sentence sits above the manual form, with the link filled in. For a missing or refused key the card to
 * add one sits between them, and "Try again" appears once a working key is saved. The form is always the same element
 * in the same place, so what was typed stays when the key state or the task is looked at again.
 */
export function FailedTask({
  task,
  community,
  keyRequired,
  problem,
  isRetrying,
  onRetry,
  onPasteLink,
  onSubmit,
  secondaryLabel,
}: FailedTaskProps) {
  const info = describeTaskFailure(task.error)
  const { data: keyState } = useAiKey()
  const hasWorkingKey = keyState?.available === true && keyState.key?.status === 'ACTIVE'
  const needsKey = info.retry === 'with-key' || keyRequired
  const canRetry = needsKey ? hasWorkingKey : info.retry === 'yes'

  return (
    <div className="flex flex-col gap-4">
      {problem && <StartProblem problem={problem} onRetry={onRetry} isRetrying={isRetrying} />}
      <ManualEntry
        url={task.sourceUrl ?? ''}
        task={task}
        community={community}
        notice={info.message}
        noticeActions={
          canRetry ? (
            <Button type="button" variant="outline" onClick={onRetry} disabled={isRetrying}>
              {TRY_AGAIN}
            </Button>
          ) : undefined
        }
        beforeForm={needsKey ? <AiKeyCard state={keyState} /> : undefined}
        secondaryLabel={secondaryLabel}
        onSubmit={onSubmit}
        onPasteLink={onPasteLink}
      />
    </div>
  )
}
