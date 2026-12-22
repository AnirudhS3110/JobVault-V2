import { Plus, Users } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { CountBubble } from '@/components/shared/count-bubble'
import { EmptyState } from '@/components/shared/empty-state'
import { ErrorState } from '@/components/shared/error-state'
import { LoadingSkeleton } from '@/components/shared/loading-skeleton'
import { PageHeader } from '@/components/shared/page-header'
import { Button } from '@/components/ui/button'
import { createCommunity, leaveCommunity, type CommunityText } from '@/features/communities/communities-api'
import {
  COMMUNITIES_DESCRIPTION,
  COMMUNITIES_LIST_LABEL,
  COMMUNITIES_TITLE,
  CREATE,
  CREATED,
  CREATE_COMMUNITY,
  CREATE_FAILED,
  CREATING,
  LOADING_COMMUNITIES,
  LOAD_COMMUNITIES_ERROR,
  memberCountLabel,
  newJobsLabel,
  NO_COMMUNITIES_DESCRIPTION,
  NO_COMMUNITIES_TITLE,
  NO_JOBS_YET,
  PENDING_TITLE,
  pendingCountLabel,
  ROLE_LABELS,
  WITHDRAW,
  withdrawLabel,
  WITHDRAWN,
  YESTERDAY,
} from '@/features/communities/communities-copy'
import { CommunityAvatar } from '@/features/communities/community-avatar'
import { CommunityForm } from '@/features/communities/community-form'
import type { Community, CommunityList } from '@/features/communities/community-schemas'
import { useCommunities, useCommunityAction, useNewJobs } from '@/features/communities/use-communities'
import { cn } from '@/lib/utils'

const TIME = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const DAY = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' })
const DAY_AND_YEAR = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

/**
 * "10:42" today, "Yesterday", otherwise "12 Dec", with the year when it is not this one. In the person's own time zone,
 * unlike the calendar dates elsewhere in the app: a clock time in UTC would be wrong for almost everyone.
 */
function activityTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const now = new Date()
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
  if (date.toDateString() === now.toDateString()) return TIME.format(date)
  if (date.toDateString() === yesterday.toDateString()) return YESTERDAY
  return (date.getFullYear() === now.getFullYear() ? DAY : DAY_AND_YEAR).format(date)
}

/** Newest shared job first; communities without jobs last, by name. */
function compareCommunities(a: Community, b: Community): number {
  if (a.latestJob && !b.latestJob) return -1
  if (!a.latestJob && b.latestJob) return 1
  if (a.latestJob && b.latestJob) {
    const byTime = Date.parse(b.latestJob.sharedAt) - Date.parse(a.latestJob.sharedAt)
    if (Number.isFinite(byTime) && byTime !== 0) return byTime
  }
  return a.name.localeCompare(b.name)
}

function CommunityRow({ community, newJobCount }: { community: Community; newJobCount: number }) {
  const latest = community.latestJob
  const when = latest ? activityTime(latest.sharedAt) : ''
  const hasNew = newJobCount > 0
  const countId = `community-new-jobs-${community.id}`

  return (
    <li className="relative flex items-center gap-3.5 px-4 py-3.5 transition-colors hover:bg-muted/40 sm:px-5">
      <CommunityAvatar community={community} size={52} />
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-baseline gap-2.5">
          <h2 className="min-w-0 flex-1 truncate text-base font-semibold">
            <Link
              to={`/communities/${community.id}`}
              aria-describedby={hasNew ? countId : undefined}
              className="rounded-sm after:absolute after:inset-0 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring"
            >
              {community.name}
            </Link>
          </h2>
          {latest && when && (
            <time
              dateTime={latest.sharedAt}
              className={cn('shrink-0 text-xs whitespace-nowrap', hasNew ? 'font-semibold text-primary' : 'text-muted-foreground')}
            >
              {when}
            </time>
          )}
        </div>
        <div className="mt-0.5 flex min-w-0 items-center gap-2.5">
          <p className={cn('min-w-0 flex-1 truncate text-sm', latest && hasNew ? 'text-foreground' : 'text-muted-foreground')}>
            {latest ? `${latest.title} at ${latest.company}` : NO_JOBS_YET}
          </p>
          <CountBubble count={newJobCount} />
          {hasNew && (
            <span id={countId} className="sr-only">
              {newJobsLabel(newJobCount)}
            </span>
          )}
        </div>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {memberCountLabel(community.memberCount)} · {ROLE_LABELS[community.role]}
          {!!community.pendingCount && ` · ${pendingCountLabel(community.pendingCount)}`}
        </p>
      </div>
    </li>
  )
}

function PendingRequests({ requests }: { requests: CommunityList['pendingRequests'] }) {
  const withdraw = useCommunityAction(leaveCommunity, { success: WITHDRAWN })
  return (
    <section aria-labelledby="pending-requests" className="flex flex-col gap-3">
      <h2 id="pending-requests" className="text-lg font-semibold">
        {PENDING_TITLE}
      </h2>
      <ul className="divide-y divide-border rounded-lg border border-border bg-card">
        {requests.map(({ community }) => (
          <li key={community.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5">
            <span className="min-w-0 wrap-anywhere">{community.name}</span>
            <Button
              variant="outline"
              size="sm"
              aria-label={withdrawLabel(community.name)}
              disabled={withdraw.isPending}
              onClick={() => withdraw.mutate(community.id)}
            >
              {WITHDRAW}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** The communities the person belongs to, the requests they are waiting on, and a form to create one. */
export function CommunitiesPage() {
  const communities = useCommunities({ live: true })
  const newJobs = useNewJobs()
  const [creating, setCreating] = useState(false)
  const navigate = useNavigate()
  const create = useCommunityAction(createCommunity, { success: CREATED, failure: CREATE_FAILED })

  const counts = new Map<string, number>()
  if (!newJobs.isError) {
    for (const item of newJobs.data?.communities ?? []) {
      if (item.count > 0) counts.set(item.id, item.count)
    }
  }

  // The Members tab has the invite link, which is what a new community needs first.
  const submit = (text: CommunityText) =>
    create.mutate(text, { onSuccess: (community) => void navigate(`/communities/${community.id}?tab=members`) })

  const renderList = () => {
    if (communities.isError) {
      return (
        <ErrorState
          error={communities.error}
          title={LOAD_COMMUNITIES_ERROR}
          onRetry={() => void communities.refetch()}
          isRetrying={communities.isFetching}
        />
      )
    }
    if (!communities.data) return <LoadingSkeleton label={LOADING_COMMUNITIES} count={3} />

    const { communities: rows, pendingRequests } = communities.data
    const ordered = [...rows].sort(compareCommunities)
    return (
      <div className="flex flex-col gap-8">
        {rows.length === 0 ? (
          <EmptyState icon={Users} title={NO_COMMUNITIES_TITLE} description={NO_COMMUNITIES_DESCRIPTION} />
        ) : (
          <ul aria-label={COMMUNITIES_LIST_LABEL} className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
            {ordered.map((community) => (
              <CommunityRow key={community.id} community={community} newJobCount={counts.get(community.id) ?? 0} />
            ))}
          </ul>
        )}
        {pendingRequests.length > 0 && <PendingRequests requests={pendingRequests} />}
      </div>
    )
  }

  return (
    <>
      <PageHeader
        title={COMMUNITIES_TITLE}
        description={COMMUNITIES_DESCRIPTION}
        actions={
          !creating && (
            <Button onClick={() => setCreating(true)}>
              <Plus aria-hidden="true" data-icon="inline-start" />
              {CREATE_COMMUNITY}
            </Button>
          )
        }
      />
      {creating && (
        <section aria-labelledby="create-community" className="mb-8 flex flex-col gap-4 rounded-lg border border-border bg-card p-5">
          <h2 id="create-community" className="text-lg font-semibold">
            {CREATE_COMMUNITY}
          </h2>
          <CommunityForm
            submitLabel={CREATE}
            submittingLabel={CREATING}
            isSubmitting={create.isPending}
            onSubmit={submit}
            actions={
              <Button type="button" variant="ghost" onClick={() => setCreating(false)}>
                Cancel
              </Button>
            }
          />
        </section>
      )}
      {renderList()}
    </>
  )
}
