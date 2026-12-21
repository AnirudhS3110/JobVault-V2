import { FolderOpen, SearchX } from 'lucide-react'
import { useRef } from 'react'
import { Link } from 'react-router-dom'
import { EmptyState } from '@/components/shared/empty-state'
import { ErrorState } from '@/components/shared/error-state'
import { LoadingSkeleton } from '@/components/shared/loading-skeleton'
import { PageHeader } from '@/components/shared/page-header'
import { Pagination } from '@/components/shared/pagination'
import { Button } from '@/components/ui/button'
import { ContributionRow } from '@/features/contributions/contribution-row'
import { ContributionsFilter } from '@/features/contributions/contributions-filter'
import {
  CLEAR_SEARCH,
  CONTRIBUTIONS_DESCRIPTION,
  CONTRIBUTIONS_LIST_LABEL,
  CONTRIBUTIONS_TITLE,
  FIRST_PAGE,
  LOAD_CONTRIBUTIONS_ERROR_TITLE,
  LOADING_CONTRIBUTIONS_LABEL,
  ADD_JOB_ACTION,
  NONE_DESCRIPTION,
  NONE_FILTERED,
  NONE_TITLE,
  NO_MATCH_DESCRIPTION,
  NO_MATCH_TITLE,
  PAGE_BEYOND_END_DESCRIPTION,
  PAGE_BEYOND_END_TITLE,
  SHOW_ALL,
  contributionsSummary,
} from '@/features/contributions/contributions-copy'
import { useContributionsParams } from '@/features/contributions/use-contributions-params'
import { useMyJobs } from '@/features/contributions/use-my-jobs'
import { SearchBar } from '@/features/jobs/search-bar'
import { cn } from '@/lib/utils'

/**
 * The person's own jobs, whoever can see them, newest first, with a search box, a visibility filter and pages that all
 * live in the URL (`?q=&visibility=&page=`). Each row has its own actions.
 */
export function ContributionsPage() {
  const { params, setQuery, setVisibility, setPage } = useContributionsParams()
  const { q, visibility, page } = params
  const jobs = useMyJobs(params)
  const resultsRef = useRef<HTMLDivElement>(null)

  const changePage = (next: number) => {
    setPage(next)
    resultsRef.current?.scrollIntoView?.({ block: 'start' })
  }

  const renderResults = () => {
    if (jobs.isError) {
      return (
        <ErrorState
          error={jobs.error}
          title={LOAD_CONTRIBUTIONS_ERROR_TITLE}
          onRetry={() => void jobs.refetch()}
          isRetrying={jobs.isFetching}
        />
      )
    }
    if (!jobs.data) return <LoadingSkeleton label={LOADING_CONTRIBUTIONS_LABEL} count={4} />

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
    if (rows.length === 0 && visibility !== 'all') {
      return (
        <EmptyState
          icon={FolderOpen}
          title={NONE_FILTERED[visibility].title}
          description={NONE_FILTERED[visibility].description}
          action={<Button variant="outline" onClick={() => setVisibility('all')}>{SHOW_ALL}</Button>}
        />
      )
    }
    if (rows.length === 0) {
      return (
        <EmptyState
          icon={FolderOpen}
          title={NONE_TITLE}
          description={NONE_DESCRIPTION}
          action={
            <Button asChild>
              <Link to="/jobs/new">{ADD_JOB_ACTION}</Link>
            </Button>
          }
        />
      )
    }

    return (
      <>
        <p role="status" className="pb-3 text-sm text-muted-foreground">
          {contributionsSummary(pagination.total, visibility, q)}
        </p>
        <ul
          aria-label={CONTRIBUTIONS_LIST_LABEL}
          aria-busy={jobs.isPlaceholderData}
          className={cn(
            'divide-y divide-border overflow-hidden rounded-lg border border-border bg-card transition-opacity',
            jobs.isPlaceholderData && 'opacity-60',
          )}
        >
          {rows.map((job) => (
            <ContributionRow key={job.id} job={job} />
          ))}
        </ul>
        <Pagination pagination={pagination} onPageChange={changePage} />
      </>
    )
  }

  return (
    <>
      <PageHeader title={CONTRIBUTIONS_TITLE} description={CONTRIBUTIONS_DESCRIPTION} />
      <div className="flex flex-col gap-3 pb-6 sm:flex-row sm:items-start sm:gap-4">
        <div className="min-w-0 flex-1 [&_form]:pb-0">
          <SearchBar query={q} onSearch={setQuery} />
        </div>
        <ContributionsFilter value={visibility} onChange={setVisibility} />
      </div>
      <div ref={resultsRef} className="scroll-mt-4">
        {renderResults()}
      </div>
    </>
  )
}
