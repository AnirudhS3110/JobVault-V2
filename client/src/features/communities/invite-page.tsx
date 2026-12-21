import { Unlink } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { EmptyState } from '@/components/shared/empty-state'
import { ErrorState } from '@/components/shared/error-state'
import { LoadingSkeleton } from '@/components/shared/loading-skeleton'
import { PageHeader } from '@/components/shared/page-header'
import { Button } from '@/components/ui/button'
import { requestToJoin } from '@/features/communities/communities-api'
import {
  ALREADY_MEMBER,
  ASK_NOTE,
  ASK_TO_JOIN,
  ASKING,
  GO_TO_COMMUNITIES,
  INVITE_INVALID_DESCRIPTION,
  INVITE_INVALID_TITLE,
  inviteHeading,
  LOAD_INVITE_ERROR,
  LOADING_INVITE,
  memberCountLabel,
  OPEN_COMMUNITY,
  REQUEST_SENT,
} from '@/features/communities/communities-copy'
import { isInviteCode } from '@/features/communities/pending-invite'
import { useCommunityAction, useInvite } from '@/features/communities/use-communities'
import { isApiError } from '@/services/api-error'

/** Where an invite link leads: what the community is, and a button to ask to join it. */
export function InvitePage() {
  const { code = '' } = useParams()
  const valid = isInviteCode(code)
  const invite = useInvite(code, valid)
  const ask = useCommunityAction(() => requestToJoin(code))

  const toCommunities = (
    <Button asChild variant="outline">
      <Link to="/communities">{GO_TO_COMMUNITIES}</Link>
    </Button>
  )

  if (!valid || (isApiError(invite.error) && invite.error.code === 'NOT_FOUND')) {
    return (
      <EmptyState icon={Unlink} headingLevel={1} title={INVITE_INVALID_TITLE} description={INVITE_INVALID_DESCRIPTION} action={toCommunities} />
    )
  }
  if (!invite.data) {
    return invite.isError ? (
      <ErrorState error={invite.error} title={LOAD_INVITE_ERROR} onRetry={() => void invite.refetch()} isRetrying={invite.isFetching} />
    ) : (
      <LoadingSkeleton label={LOADING_INVITE} count={2} />
    )
  }

  const { community, status, communityId } = invite.data
  return (
    <>
      <PageHeader
        title={inviteHeading(community.name)}
        description={
          <>
            {community.description && <span className="mb-1 block whitespace-pre-wrap wrap-anywhere">{community.description}</span>}
            <span className="text-sm">{memberCountLabel(community.memberCount)}</span>
          </>
        }
      />
      <div role="status" className="flex max-w-prose flex-col items-start gap-4">
        {status === 'NONE' && (
          <>
            <Button size="lg" disabled={ask.isPending} onClick={() => ask.mutate()}>
              {ask.isPending ? ASKING : ASK_TO_JOIN}
            </Button>
            <p className="text-sm text-muted-foreground">{ASK_NOTE}</p>
          </>
        )}
        {status === 'PENDING' && (
          <>
            <p>{REQUEST_SENT}</p>
            {toCommunities}
          </>
        )}
        {status === 'ACTIVE' && (
          <>
            <p>{ALREADY_MEMBER}</p>
            <Button asChild>
              <Link to={`/communities/${communityId ?? ''}`}>{OPEN_COMMUNITY}</Link>
            </Button>
          </>
        )}
      </div>
    </>
  )
}
