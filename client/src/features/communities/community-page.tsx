import { ArrowLeft, Plus, SearchX } from 'lucide-react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { EmptyState } from '@/components/shared/empty-state'
import { ErrorState } from '@/components/shared/error-state'
import { LoadingSkeleton } from '@/components/shared/loading-skeleton'
import { PageHeader } from '@/components/shared/page-header'
import { Button } from '@/components/ui/button'
import {
  ALL_COMMUNITIES,
  LOADING_COMMUNITY,
  LOAD_COMMUNITY_ERROR,
  memberCountLabel,
  NOT_AVAILABLE_DESCRIPTION,
  NOT_AVAILABLE_TITLE,
  ROLE_LABELS,
  SHARE_A_JOB,
  TAB_LABELS,
  TABS_LABEL,
} from '@/features/communities/communities-copy'
import { CommunityAvatar } from '@/features/communities/community-avatar'
import { CommunityJobs } from '@/features/communities/community-jobs'
import { CommunityMembers } from '@/features/communities/community-members'
import type { Community } from '@/features/communities/community-schemas'
import { CommunitySettings } from '@/features/communities/community-settings'
import { isCommunityId, useCommunity } from '@/features/communities/use-communities'
import { cn } from '@/lib/utils'
import { isApiError } from '@/services/api-error'

type Tab = keyof typeof TAB_LABELS

/** `?tab=`: Jobs when it is missing or unknown, or when it names a section this person does not have. */
function tabFrom(raw: string | null, isAdmin: boolean): Tab {
  if (raw === 'members') return 'members'
  return raw === 'settings' && isAdmin ? 'settings' : 'jobs'
}

function Tabs({ community, current }: { community: Community; current: Tab }) {
  const tabs: Tab[] = community.role === 'ADMIN' ? ['jobs', 'members', 'settings'] : ['jobs', 'members']
  return (
    <nav aria-label={TABS_LABEL} className="mb-6 border-b border-border">
      <ul className="flex gap-1">
        {tabs.map((tab) => (
          <li key={tab}>
            <Link
              to={tab === 'jobs' ? `/communities/${community.id}` : `/communities/${community.id}?tab=${tab}`}
              aria-current={tab === current ? 'page' : undefined}
              className={cn(
                '-mb-px block border-b-2 border-transparent px-3 py-2 text-sm font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring',
                tab === current && 'border-primary text-foreground',
              )}
            >
              {TAB_LABELS[tab]}
              {tab === 'members' && !!community.pendingCount && (
                <>
                  {' '}
                  <span className="rounded-full bg-secondary px-1.5 py-0.5 text-xs text-secondary-foreground">
                    {community.pendingCount}
                    <span className="sr-only"> waiting to join</span>
                  </span>
                </>
              )}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  )
}

/**
 * One community: the jobs shared in it, its members and, for the admin, its settings. A 404 means "deleted, or you are
 * not a member" and the page does not say which.
 */
export function CommunityPage() {
  const { id = '' } = useParams()
  const [searchParams] = useSearchParams()
  const query = useCommunity(id)

  const back = (
    <Button asChild variant="ghost" size="sm" className="mb-3 -ml-2.5">
      <Link to="/communities">
        <ArrowLeft aria-hidden="true" data-icon="inline-start" />
        {ALL_COMMUNITIES}
      </Link>
    </Button>
  )

  if (!isCommunityId(id) || (isApiError(query.error) && query.error.code === 'NOT_FOUND')) {
    return (
      <>
        {back}
        <EmptyState icon={SearchX} headingLevel={1} title={NOT_AVAILABLE_TITLE} description={NOT_AVAILABLE_DESCRIPTION} />
      </>
    )
  }
  if (!query.data) {
    return (
      <>
        {back}
        {query.isError ? (
          <ErrorState error={query.error} title={LOAD_COMMUNITY_ERROR} onRetry={() => void query.refetch()} isRetrying={query.isFetching} />
        ) : (
          <LoadingSkeleton label={LOADING_COMMUNITY} count={4} />
        )}
      </>
    )
  }

  const community = query.data
  const tab = tabFrom(searchParams.get('tab'), community.role === 'ADMIN')
  return (
    <>
      {back}
      <PageHeader
        media={<CommunityAvatar community={community} size={56} />}
        title={community.name}
        description={
          <>
            {community.description && <span className="mb-1 block whitespace-pre-wrap wrap-anywhere">{community.description}</span>}
            <span className="text-sm">
              {memberCountLabel(community.memberCount)} · {ROLE_LABELS[community.role]}
            </span>
          </>
        }
        actions={
          community.canShare && (
            <Button asChild>
              <Link to={`/jobs/new?community=${community.id}`}>
                <Plus aria-hidden="true" data-icon="inline-start" />
                {SHARE_A_JOB}
              </Link>
            </Button>
          )
        }
      />
      <Tabs community={community} current={tab} />
      {/* Keyed by community, so nothing typed or opened in one shows up in the next. */}
      {tab === 'jobs' && <CommunityJobs key={id} community={community} />}
      {tab === 'members' && <CommunityMembers key={id} community={community} />}
      {tab === 'settings' && <CommunitySettings key={id} community={community} />}
    </>
  )
}
