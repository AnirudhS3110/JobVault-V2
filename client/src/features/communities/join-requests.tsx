import { ErrorState } from '@/components/shared/error-state'
import { LoadingSkeleton } from '@/components/shared/loading-skeleton'
import { UserAvatar } from '@/components/shared/user-avatar'
import { Button } from '@/components/ui/button'
import { approveRequest, declineRequest } from '@/features/communities/communities-api'
import {
  APPROVE,
  approved,
  approveLabel,
  DECLINE,
  DECLINED,
  declineLabel,
  LOAD_REQUESTS_ERROR,
  LOADING_REQUESTS,
  moreRequests,
  NO_REQUESTS,
  REQUESTS_HINT,
  REQUESTS_TITLE,
  UNKNOWN_PERSON,
} from '@/features/communities/communities-copy'
import type { JoinRequest } from '@/features/communities/community-schemas'
import { useCommunityAction, useJoinRequests } from '@/features/communities/use-communities'
import { formatDate } from '@/lib/format-date'

function RequestRow({ communityId, request }: { communityId: string; request: JoinRequest }) {
  const name = request.user?.name ?? UNKNOWN_PERSON
  const approve = useCommunityAction(() => approveRequest(communityId, request.id), { success: approved(name) })
  const decline = useCommunityAction(() => declineRequest(communityId, request.id), { success: DECLINED })
  const busy = approve.isPending || decline.isPending
  const asked = formatDate(request.requestedAt)

  return (
    <li className="flex flex-wrap items-center gap-3 px-4 py-3 sm:px-5">
      <UserAvatar name={name} picture={request.user?.profilePicture} />
      <div className="min-w-0 flex-1">
        <p className="wrap-anywhere">{name}</p>
        {asked && <p className="text-xs text-muted-foreground">Asked {asked}</p>}
      </div>
      <div className="flex gap-2">
        <Button size="sm" aria-label={approveLabel(name)} disabled={busy} onClick={() => approve.mutate()}>
          {APPROVE}
        </Button>
        <Button size="sm" variant="outline" aria-label={declineLabel(name)} disabled={busy} onClick={() => decline.mutate()}>
          {DECLINE}
        </Button>
      </div>
    </li>
  )
}

/** People waiting to join, oldest first. For the admin and moderators. */
export function JoinRequests({ communityId }: { communityId: string }) {
  const requests = useJoinRequests(communityId)

  const renderList = () => {
    if (requests.isError) {
      return (
        <ErrorState error={requests.error} title={LOAD_REQUESTS_ERROR} onRetry={() => void requests.refetch()} isRetrying={requests.isFetching} />
      )
    }
    if (!requests.data) return <LoadingSkeleton label={LOADING_REQUESTS} count={1} />
    const { requests: rows, pagination } = requests.data
    if (rows.length === 0) return <p className="text-muted-foreground">{NO_REQUESTS}</p>
    return (
      <>
        <p className="text-sm text-muted-foreground">{REQUESTS_HINT}</p>
        <ul aria-labelledby="join-requests" className="divide-y divide-border rounded-lg border border-border bg-card">
          {rows.map((request) => (
            <RequestRow key={request.id} communityId={communityId} request={request} />
          ))}
        </ul>
        {pagination.total > rows.length && <p className="text-sm text-muted-foreground">{moreRequests(rows.length, pagination.total)}</p>}
      </>
    )
  }

  return (
    <section aria-labelledby="join-requests" className="flex flex-col gap-3">
      <h2 id="join-requests" className="text-lg font-semibold">
        {REQUESTS_TITLE}
      </h2>
      {renderList()}
    </section>
  )
}
