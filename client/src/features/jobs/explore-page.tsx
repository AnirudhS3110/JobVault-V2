import { SearchX, SlidersHorizontal, Telescope } from 'lucide-react'
import { useRef, useState } from 'react'
import { EmptyState } from '@/components/shared/empty-state'
import { ErrorState } from '@/components/shared/error-state'
import { LoadingSkeleton } from '@/components/shared/loading-skeleton'
import { PageHeader } from '@/components/shared/page-header'
import { Pagination } from '@/components/shared/pagination'
import { SiteFilter } from '@/components/shared/site-filter'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { activeFilterCount } from '@/features/jobs/explore-filters'
import { useMediaQuery } from '@/hooks/use-media-query'
import { useStickyTop } from '@/hooks/use-sticky-top'
import { JobFilterPanel } from '@/features/jobs/job-filter-panel'
import { JobList } from '@/features/jobs/job-list'
import {
  CLEAR_ALL_FILTERS,
  CLEAR_SEARCH,
  EXPLORE_DESCRIPTION,
  EXPLORE_TITLE,
  FILTERS_SHEET_DESCRIPTION,
  FILTERS_SHEET_TITLE,
  FIRST_PAGE,
  LOAD_JOBS_ERROR_TITLE,
  LOADING_JOBS_LABEL,
  NO_FILTERS_DESCRIPTION,
  NO_FILTERS_TITLE,
  NO_JOBS_DESCRIPTION,
  NO_JOBS_TITLE,
  NO_MATCH_DESCRIPTION,
  NO_MATCH_TITLE,
  PAGE_BEYOND_END_DESCRIPTION,
  PAGE_BEYOND_END_TITLE,
  SORT_BY_LABEL,
  SORT_LABELS,
  filtersButton,
  resultsRange,
} from '@/features/jobs/jobs-copy'
import { SearchBar } from '@/features/jobs/search-bar'
import { useExploreJobs } from '@/features/jobs/use-explore-jobs'
import { useExploreParams } from '@/features/jobs/use-explore-params'
import { useJobFilters } from '@/features/jobs/use-job-filters'
import { cn } from '@/lib/utils'

/** Width at which the fixed filter panel replaces the Filters button and drawer. */
const PANEL_QUERY = '(min-width: 1280px)'

/**
 * Public jobs, newest first (or closing soonest), with the search, filters, sort and page in the URL. A filter panel
 * sits at the left when there is room; narrower screens open the same panel in a sheet.
 */
export function ExplorePage() {
  const { params, setQuery, setPage, toggleFilter, setSites, setExperience, setPostedWithin, setOpenOnly, setSort, clearAll } = useExploreParams()
  const { q, page } = params
  const jobs = useExploreJobs(params)
  const filtersQuery = useJobFilters(params)
  const isWidePanel = useMediaQuery(PANEL_QUERY)
  const [sheetOpen, setSheetOpen] = useState(false)
  const resultsRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLElement>(null)
  const panelTop = useStickyTop(panelRef, isWidePanel)
  const applied = activeFilterCount(params)
  const siteOptions = filtersQuery.data?.site ?? []

  const changePage = (next: number) => {
    setPage(next)
    resultsRef.current?.scrollIntoView?.({ block: 'start' })
  }

  const filterPanel = (inSheet: boolean) => (
    <JobFilterPanel
      filters={filtersQuery.data}
      isLoading={filtersQuery.isLoading}
      error={filtersQuery.isError ? filtersQuery.error : null}
      isRetrying={filtersQuery.isFetching}
      onRetry={() => void filtersQuery.refetch()}
      params={params}
      onToggle={toggleFilter}
      onExperience={setExperience}
      onPostedWithin={setPostedWithin}
      onOpenOnly={setOpenOnly}
      onClearAll={clearAll}
      inSheet={inSheet}
    />
  )

  const renderResults = () => {
    if (jobs.isError) {
      return <ErrorState error={jobs.error} title={LOAD_JOBS_ERROR_TITLE} onRetry={() => void jobs.refetch()} isRetrying={jobs.isFetching} />
    }
    if (!jobs.data) return <LoadingSkeleton label={LOADING_JOBS_LABEL} count={6} />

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
    if (rows.length === 0 && applied > 0) {
      return (
        <EmptyState
          icon={SearchX}
          title={NO_FILTERS_TITLE}
          description={NO_FILTERS_DESCRIPTION}
          action={<Button variant="outline" onClick={clearAll}>{CLEAR_ALL_FILTERS}</Button>}
        />
      )
    }
    if (rows.length === 0) {
      return q ? (
        <EmptyState
          icon={SearchX}
          title={NO_MATCH_TITLE}
          description={`Nothing matched “${q}”. ${NO_MATCH_DESCRIPTION}`}
          action={<Button variant="outline" onClick={() => setQuery('')}>{CLEAR_SEARCH}</Button>}
        />
      ) : (
        <EmptyState icon={Telescope} title={NO_JOBS_TITLE} description={NO_JOBS_DESCRIPTION} />
      )
    }
    return (
      <>
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3">
          <p role="status" className="text-sm text-muted-foreground">
            {resultsRange(pagination.page, pagination.limit, pagination.total, q)}
          </p>
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            <span>{SORT_BY_LABEL}</span>
            <select
              aria-label={SORT_BY_LABEL}
              value={params.sort ?? 'newest'}
              onChange={(event) => setSort(event.target.value === 'closing' ? 'closing' : 'newest')}
              className="h-8 rounded-lg border border-border bg-card px-2 text-base text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm"
            >
              <option value="newest">{SORT_LABELS.newest}</option>
              <option value="closing">{SORT_LABELS.closing}</option>
            </select>
          </label>
        </div>
        <JobList jobs={rows} isRefreshing={jobs.isPlaceholderData} />
        <Pagination pagination={pagination} onPageChange={changePage} />
      </>
    )
  }

  return (
    <>
      <PageHeader title={EXPLORE_TITLE} description={EXPLORE_DESCRIPTION} />
      <SearchBar query={q} onSearch={setQuery} />
      <div className={cn('flex min-w-0 flex-col gap-6', isWidePanel && 'flex-row items-start')}>
        {isWidePanel && (
          <aside
            ref={panelRef}
            aria-label="Job filters"
            style={{ top: panelTop }}
            className="sticky w-[21.875rem] shrink-0 overflow-hidden rounded-xl border border-border bg-card shadow-sm"
          >
            {filterPanel(false)}
          </aside>
        )}
        <div className="min-w-0 flex-1">
          {!isWidePanel && (
            <div className="pb-4">
              <Button type="button" variant="outline" onClick={() => setSheetOpen(true)} aria-haspopup="dialog">
                <SlidersHorizontal aria-hidden="true" data-icon="inline-start" />
                {filtersButton(applied)}
              </Button>
            </div>
          )}
          <SiteFilter
            options={siteOptions}
            selected={params.site ?? []}
            onChange={setSites}
            className="pb-4"
          />
          <div ref={resultsRef} className="scroll-mt-4">
            {renderResults()}
          </div>
        </div>
      </div>
      {!isWidePanel && (
        <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
          <SheetContent side="left" className="w-[min(22rem,92vw)] max-w-none gap-0 overflow-y-auto p-0">
            <SheetTitle className="sr-only">{FILTERS_SHEET_TITLE}</SheetTitle>
            <SheetDescription className="sr-only">{FILTERS_SHEET_DESCRIPTION}</SheetDescription>
            {filterPanel(true)}
          </SheetContent>
        </Sheet>
      )}
    </>
  )
}
