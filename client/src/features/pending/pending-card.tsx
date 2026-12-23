import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { describeTaskFailure } from '@/features/extraction/extraction-failures'
import type { ExtractionTask } from '@/features/extraction/extraction-schemas'
import {
  ADD_KEY_IN_PROFILE,
  ENTER_BY_HAND,
  INCOMPLETE_NOTE,
  pendingPostName,
  READING,
  REMOVE,
  REVIEW,
  TRY_AGAIN,
  WAITING,
} from '@/features/pending/pending-copy'
import { useRemovePendingPost, useRetryPendingPost } from '@/features/pending/use-pending-posts'

/** One card on Pending posts: its name, state and actions, shown as plain text only. */
export function PendingCard({ task }: { task: ExtractionTask }) {
  const retry = useRetryPendingPost()
  const remove = useRemovePendingPost()
  const busy = retry.isPending || remove.isPending
  const name = pendingPostName(task)
  const info = task.status === 'FAILED' ? describeTaskFailure(task.error) : null
  const unfinished = task.status === 'QUEUED' || task.status === 'PROCESSING'
  const completed = task.status === 'COMPLETED'
  const todoHref = `/jobs/new?task=${task.id}`

  return (
    <li className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <h2 className="font-medium wrap-anywhere">{name}</h2>
        {unfinished && (
          <p className="mt-1 text-sm text-muted-foreground">{task.status === 'QUEUED' ? WAITING : READING}</p>
        )}
        {info && <p className="mt-1 text-sm text-muted-foreground wrap-anywhere">{info.message}</p>}
        {completed && task.captured?.cutOff === true && (
          <p className="mt-1 text-sm text-muted-foreground">{INCOMPLETE_NOTE}</p>
        )}
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        {completed && (
          <Button asChild variant="outline" size="sm">
            <Link to={todoHref}>{REVIEW}</Link>
          </Button>
        )}
        {info?.retry === 'yes' && (
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => retry.mutate(task.id)}>
            {TRY_AGAIN}
          </Button>
        )}
        {info?.retry === 'with-key' && (
          <Button asChild variant="outline" size="sm">
            <Link to="/profile">{ADD_KEY_IN_PROFILE}</Link>
          </Button>
        )}
        {(completed || info !== null) && (
          <>
            {info && (
              <Button asChild variant="ghost" size="sm">
                <Link to={todoHref}>{ENTER_BY_HAND}</Link>
              </Button>
            )}
            <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => remove.mutate(task.id)}>
              {REMOVE}
            </Button>
          </>
        )}
      </div>
    </li>
  )
}
