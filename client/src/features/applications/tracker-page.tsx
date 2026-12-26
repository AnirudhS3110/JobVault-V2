import { Inbox, SearchX } from 'lucide-react'
import { useCallback, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ConfirmDialog } from '@/components/shared/confirm-dialog'
import { EmptyState } from '@/components/shared/empty-state'
import { ErrorState } from '@/components/shared/error-state'
import { PageHeader } from '@/components/shared/page-header'
import { SiteFilter } from '@/components/shared/site-filter'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import type { TrackedApplication } from '@/features/applications/application-schemas'
import {
  CLEAR_FILTERS,
  EMPTY_TRACKER_DESCRIPTION,
  EMPTY_TRACKER_TITLE,
  EXPLORE_JOBS_ACTION,
  LOAD_TRACKER_ERROR_TITLE,
  LOADING_TABLE_LABEL,
  NO_MATCHES_DESCRIPTION,
  NO_MATCHES_TITLE,
  REMOVE_MANY_DESCRIPTION,
  TABLE_NOTE,
  TRACKER_DESCRIPTION,
  TRACKER_TITLE,
  jobsShown,
  removeManyAction,
  removeManyTitle,
  showMoreJobs,
} from '@/features/applications/applications-copy'
import { ApplicationSheet } from '@/features/applications/application-sheet'
import { RemoveApplicationDialog } from '@/features/applications/remove-application-dialog'
import { useMediaQuery } from '@/hooks/use-media-query'
import { TrackerCards } from '@/features/applications/tracker-cards'
import { TrackerStageBar, type StageTotals } from '@/features/applications/tracker-stage-bar'
import { TrackerTable, type TrackerListProps } from '@/features/applications/tracker-table'
import { TrackerToolbar } from '@/features/applications/tracker-toolbar'
import {
  filterRows,
  flattenLanes,
  siteOptionsFor,
  sortRows,
  type RecordsByStatus,
  type SortState,
} from '@/features/applications/tracker-rows'
import { useMoveApplications, useRemoveApplications } from '@/features/applications/use-bulk-tracker-actions'
import { useLanded } from '@/features/applications/use-landed'
import { useMovingIds, useMoveApplication } from '@/features/applications/use-move-application'
import { useTrackerLanes } from '@/features/applications/use-tracker-lanes'
import { useTrackerSelection } from '@/features/applications/use-tracker-selection'
import type { JobSite } from '@/lib/job-sites'
import { APPLICATION_STATUSES, type ApplicationStatus } from '@/types/application-status'

const SHEET_PARAM = 'application'
/** Below Tailwind's `md`, the wide table is replaced by cards. */
const CARDS_QUERY = '(max-width: 767px)'

/**
 * The tracker: one row per job, with the seven statuses as a bar of counts that narrows the list. Changing a status
 * (from a row's menu, or for the ticked rows) shows at once and is undone if the server refuses. A record opens in a
 * sheet over the list, addressed by `?application=<id>`.
 */
export function TrackerPage() {
  const isCards = useMediaQuery(CARDS_QUERY)
  const lanes = useTrackerLanes()
  const move = useMoveApplication()
  const { moveMany, isPending: movingMany } = useMoveApplications()
  const removeMany = useRemoveApplications()
  const movingIds = useMovingIds()
  const [searchParams, setSearchParams] = useSearchParams()
  const [status, setStatus] = useState<ApplicationStatus | null>(null)
  const [query, setQuery] = useState('')
  const [sites, setSites] = useState<JobSite[]>([])
  const [sort, setSort] = useState<SortState | null>(null)
  const [removing, setRemoving] = useState<TrackedApplication | null>(null)
  // The ticked rows the question "remove these?" is about, and whether it is showing (the list stays while it closes).
  const [removingMany, setRemovingMany] = useState<TrackedApplication[]>([])
  const [removeManyOpen, setRemoveManyOpen] = useState(false)
  // Where focus goes if the question is cancelled: a row's menu button (its menu item is gone by then). Empty for
  // the sheet's own Remove button, which keeps focus and gets it back by itself.
  const removeReturnFocus = useRef<HTMLElement | null>(null)
  const removeManyReturnFocus = useRef<HTMLElement | null>(null)
  const openId = searchParams.get(SHEET_PARAM)

  const { landedId, markLanded } = useLanded()

  const { mutate: moveApplication } = move
  const handleMove = useCallback(
    (application: TrackedApplication, next: ApplicationStatus) =>
      // The ring is for a move the server has saved; a refused move puts the row back and gets none.
      moveApplication({ application, status: next }, { onSuccess: () => markLanded(application.id) }),
    [moveApplication, markLanded],
  )
  const requestRemove = useCallback((application: TrackedApplication, menuButton: HTMLElement | null = null) => {
    removeReturnFocus.current = menuButton
    setRemoving(application)
  }, [])
  const closeSheet = useCallback(() => {
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current)
        next.delete(SHEET_PARAM)
        return next
      },
      { replace: true },
    )
  }, [setSearchParams])

  const recordsByStatus: RecordsByStatus = Object.fromEntries(APPLICATION_STATUSES.map((s) => [s, lanes[s].data?.records]))
  const allRows = flattenLanes(recordsByStatus)
  const statusAndSearchRows = filterRows(allRows, status, query)
  const siteOptions = siteOptionsFor(statusAndSearchRows, sites)
  const rows = sortRows(filterRows(allRows, status, query, sites), sort)
  const selection = useTrackerSelection(rows.map((row) => row.id))
  const selectedRows = rows.filter((row) => selection.isSelected(row.id))
  const listProps: TrackerListProps = {
    rows,
    sort,
    onSortChange: setSort,
    selection,
    movingIds,
    landedId,
    onMove: handleMove,
    onRemove: requestRemove,
  }

  // A status that could not be loaded has no count (never a false 0). While it loads it shows as none.
  const totals = Object.fromEntries(
    APPLICATION_STATUSES.map((s) => [s, lanes[s].isError && !lanes[s].data ? null : (lanes[s].data?.total ?? 0)]),
  ) as StageTotals

  // Only when every lane has answered and all are empty is the tracker empty; one lane that failed is not "nothing".
  const allEmpty = APPLICATION_STATUSES.every((s) => lanes[s].isSuccess && lanes[s].data.total === 0)
  const loading = allRows.length === 0 && APPLICATION_STATUSES.some((s) => lanes[s].isPending)
  const shown = status ? [status] : APPLICATION_STATUSES
  const failedLanes = APPLICATION_STATUSES.filter((s) => lanes[s].isError)
  const moreLanes = shown.filter((s) => lanes[s].hasNextPage && !lanes[s].isError)
  const left = moreLanes.reduce((sum, s) => sum + Math.max(0, (lanes[s].data?.total ?? 0) - (lanes[s].data?.records.length ?? 0)), 0)
  const loadingMore = moreLanes.some((s) => lanes[s].isFetchingNextPage)
  const filtering = status !== null || query.trim() !== '' || sites.length > 0

  const retryFailed = () => {
    for (const s of failedLanes) void lanes[s].refetch()
  }
  const loadMore = () => {
    for (const s of moreLanes) void lanes[s].fetchNextPage()
  }
  const clearFilters = () => {
    setStatus(null)
    setQuery('')
    setSites([])
  }
  const askRemoveSelected = (menuButton: HTMLElement | null) => {
    removeManyReturnFocus.current = menuButton
    setRemovingMany(selectedRows)
    setRemoveManyOpen(true)
  }

  return (
    <>
      <PageHeader title={TRACKER_TITLE} description={TRACKER_DESCRIPTION} />
      {allEmpty ? (
        <EmptyState
          icon={Inbox}
          title={EMPTY_TRACKER_TITLE}
          description={EMPTY_TRACKER_DESCRIPTION}
          action={
            <Button asChild>
              <Link to="/explore">{EXPLORE_JOBS_ACTION}</Link>
            </Button>
          }
        />
      ) : (
        <div className="flex flex-col gap-4">
          <TrackerStageBar totals={totals} active={status} onChange={setStatus} />
          <TrackerToolbar
            query={query}
            onQueryChange={setQuery}
            selectedCount={selection.count}
            allSelected={selection.allSelected}
            someSelected={selection.someSelected}
            onSelectAll={selection.setAll}
            onMoveSelected={(next) => void moveMany(selectedRows, next)}
            onRemoveSelected={askRemoveSelected}
            busy={movingMany || removeMany.isPending}
          />
          <SiteFilter options={siteOptions} selected={sites} onChange={setSites} />
          {failedLanes.length > 0 && (
            <ErrorState
              error={lanes[failedLanes[0]!].error}
              title={LOAD_TRACKER_ERROR_TITLE}
              onRetry={retryFailed}
              isRetrying={failedLanes.some((s) => lanes[s].isFetching)}
              className="px-4 py-4 sm:items-start sm:text-left"
            />
          )}
          {loading ? (
            <div role="status" aria-label={LOADING_TABLE_LABEL} className="flex flex-col gap-2">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          ) : rows.length === 0 ? (
            filtering && (
              <EmptyState
                icon={SearchX}
                title={NO_MATCHES_TITLE}
                description={NO_MATCHES_DESCRIPTION}
                action={
                  <Button variant="outline" onClick={clearFilters}>
                    {CLEAR_FILTERS}
                  </Button>
                }
              />
            )
          ) : isCards ? (
            <TrackerCards {...listProps} />
          ) : (
            <TrackerTable {...listProps} />
          )}
          <p role="status" className="sr-only">
            {!loading && jobsShown(rows.length)}
          </p>
          {moreLanes.length > 0 && (
            <div className="flex flex-col items-center gap-1">
              <Button variant="outline" onClick={loadMore} disabled={loadingMore}>
                {loadingMore ? 'Loading…' : showMoreJobs(left)}
              </Button>
              <p className="text-xs text-muted-foreground">{TABLE_NOTE}</p>
            </div>
          )}
        </div>
      )}
      <ApplicationSheet
        applicationId={openId}
        onClose={closeSheet}
        moving={openId !== null && movingIds.has(openId)}
        onMove={handleMove}
        onRemove={requestRemove}
      />
      <RemoveApplicationDialog
        application={removing}
        onClose={() => setRemoving(null)}
        onRemoved={closeSheet}
        returnFocusRef={removeReturnFocus}
      />
      <ConfirmDialog
        open={removeManyOpen}
        onOpenChange={(open) => {
          if (!open) setRemoveManyOpen(false)
        }}
        title={removeManyTitle(removingMany.length)}
        description={REMOVE_MANY_DESCRIPTION}
        confirmLabel={removeManyAction(removingMany.length)}
        destructive
        returnFocusRef={removeManyReturnFocus}
        isPending={removeMany.isPending}
        onConfirm={() => removeMany.mutate(removingMany, { onSuccess: () => setRemoveManyOpen(false) })}
      />
    </>
  )
}
