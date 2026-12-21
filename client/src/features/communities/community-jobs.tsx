import { SearchX, Telescope } from 'lucide-react'
import { useRef, useState } from 'react'
import { ConfirmDialog } from '@/components/shared/confirm-dialog'
import { EmptyState } from '@/components/shared/empty-state'
import { ErrorState } from '@/components/shared/error-state'
import { LoadingSkeleton } from '@/components/shared/loading-skeleton'
import { Pagination } from '@/components/shared/pagination'
import { Button } from '@/components/ui/button'
import { removeCommunityJob } from '@/features/communities/communities-api'
import {
  JOB_REMOVED,
  NO_JOBS_DESCRIPTION,
  NO_JOBS_TITLE,
  REMOVE_JOB,
  REMOVE_JOB_CONFIRM,
  REMOVE_JOB_DESCRIPTION,
  removeJobLabel,
  removeJobTitle,
} from '@/features/communities/communities-copy'
import type { Community } from '@/features/communities/community-schemas'
import { useCommunityAction, useCommunityJobs } from '@/features/communities/use-communities'
import { JobList } from '@/features/jobs/job-list'
import type { Job } from '@/features/jobs/job-schemas'
import {
  CLEAR_SEARCH,
  FIRST_PAGE,
  LOAD_JOBS_ERROR_TITLE,
  LOADING_JOBS_LABEL,
  NO_MATCH_DESCRIPTION,
  NO_MATCH_TITLE,
  PAGE_BEYOND_END_DESCRIPTION,
  PAGE_BEYOND_END_TITLE,
  resultsSummary,
} from '@/features/jobs/jobs-copy'
import { SearchBar } from '@/features/jobs/search-bar'
import { useExploreParams } from '@/features/jobs/use-explore-params'

/** Takes one job out of the community, after asking. Shown to the admin and moderators. */
function RemoveJobButton({ communityId, job }: { communityId: string; job: Job }) {
  const [open, setOpen] = useState(false)
  const remove = useCommunityAction(() => removeCommunityJob(communityId, job.id), { success: JOB_REMOVED })
  return (
    <>
      <Button variant="ghost" size="sm" aria-label={removeJobLabel(job.title)} onClick={() => setOpen(true)}>
        {REMOVE_JOB}
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={removeJobTitle(job.title)}
        description={REMOVE_JOB_DESCRIPTION}
        confirmLabel={REMOVE_JOB_CONFIRM}
        destructive
        isPending={remove.isPending}
        onConfirm={() => remove.mutate(undefined, { onSuccess: () => setOpen(false) })}
      />
    </>
  )
}

/** The jobs shared in one community, newest first, searched and paged in the URL like Explore's. */
export function CommunityJobs({ community }: { community: Community }) {
  const { params, setQuery, setPage } = useExploreParams()
  const { q, page } = params
  const jobs = useCommunityJobs(community.id, params)
  const resultsRef = useRef<HTMLDivElement>(null)

  const changePage = (next: number) => {
    setPage(next)
    resultsRef.current?.scrollIntoView?.({ block: 'start' })
  }

  const renderResults = () => {
    if (jobs.isError) {
      return <ErrorState error={jobs.error} title={LOAD_JOBS_ERROR_TITLE} onRetry={() => void jobs.refetch()} isRetrying={jobs.isFetching} />
    }
    if (!jobs.data) return <LoadingSkeleton label={LOADING_JOBS_LABEL} count={4} />

    const { jobs: rows, pagination } = jobs.data
    if (rows.length === 0 && page > 1) {
      return (
        <EmptyState
          icon={SearchX}
          title={PAGE_BEYOND_END_TITLE}
          description={PAGE_BEYOND_END_DESCRIPTION}
          action={<Button variant="outline" onClick={() => changePage(1)}>{FIRST_PAGE}</Button>}
        />
      )
    }
    if (rows.length === 0 && q) {
      return (
        <EmptyState
          icon={SearchX}
          title={NO_MATCH_TITLE}
          description={`Nothing matched “${q}”. ${NO_MATCH_DESCRIPTION}`}
          action={<Button variant="outline" onClick={() => setQuery('')}>{CLEAR_SEARCH}</Button>}
        />
      )
    }
    if (rows.length === 0) return <EmptyState icon={Telescope} title={NO_JOBS_TITLE} description={NO_JOBS_DESCRIPTION} />

    return (
      <>
        <p role="status" className="pb-3 text-sm text-muted-foreground">
          {resultsSummary(pagination.total, q)}
        </p>
        <JobList
          jobs={rows}
          isRefreshing={jobs.isPlaceholderData}
          renderActions={community.role === 'MEMBER' ? undefined : (job) => <RemoveJobButton communityId={community.id} job={job} />}
        />
        <Pagination pagination={pagination} onPageChange={changePage} />
      </>
    )
  }

  return (
    <>
      <SearchBar query={q} onSearch={setQuery} />
      <div ref={resultsRef} className="scroll-mt-4">
        {renderResults()}
      </div>
    </>
  )
}
