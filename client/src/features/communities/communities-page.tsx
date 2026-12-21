import { Plus, Users } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { EmptyState } from '@/components/shared/empty-state'
import { ErrorState } from '@/components/shared/error-state'
import { LoadingSkeleton } from '@/components/shared/loading-skeleton'
import { PageHeader } from '@/components/shared/page-header'
import { Badge } from '@/components/ui/badge'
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
  NO_COMMUNITIES_DESCRIPTION,
  NO_COMMUNITIES_TITLE,
  PENDING_TITLE,
  pendingCountLabel,
  ROLE_LABELS,
  WITHDRAW,
  withdrawLabel,
  WITHDRAWN,
} from '@/features/communities/communities-copy'
import { CommunityForm } from '@/features/communities/community-form'
import type { Community, CommunityList } from '@/features/communities/community-schemas'
import { useCommunities, useCommunityAction } from '@/features/communities/use-communities'

function CommunityRow({ community }: { community: Community }) {
  return (
    <li className="relative flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-4 transition-colors hover:bg-muted/40 sm:px-5">
      <div className="min-w-0">
        <h2 className="text-base font-semibold wrap-anywhere">
          <Link
            to={`/communities/${community.id}`}
            className="rounded-sm after:absolute after:inset-0 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring"
          >
            {community.name}
          </Link>
        </h2>
        <p className="text-sm text-muted-foreground">
          {memberCountLabel(community.memberCount)}
          {!!community.pendingCount && ` · ${pendingCountLabel(community.pendingCount)}`}
        </p>
      </div>
      <Badge variant="outline">{ROLE_LABELS[community.role]}</Badge>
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
  const communities = useCommunities()
  const [creating, setCreating] = useState(false)
  const navigate = useNavigate()
  const create = useCommunityAction(createCommunity, { success: CREATED, failure: CREATE_FAILED })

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
    return (
      <div className="flex flex-col gap-8">
        {rows.length === 0 ? (
          <EmptyState icon={Users} title={NO_COMMUNITIES_TITLE} description={NO_COMMUNITIES_DESCRIPTION} />
        ) : (
          <ul aria-label={COMMUNITIES_LIST_LABEL} className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
            {rows.map((community) => (
              <CommunityRow key={community.id} community={community} />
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
