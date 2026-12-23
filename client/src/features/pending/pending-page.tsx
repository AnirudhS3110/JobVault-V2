import { Inbox, SearchX } from 'lucide-react'
import { useRef } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { EmptyState } from '@/components/shared/empty-state'
import { ErrorState } from '@/components/shared/error-state'
import { LoadingSkeleton } from '@/components/shared/loading-skeleton'
import { PageHeader } from '@/components/shared/page-header'
import { Pagination } from '@/components/shared/pagination'
import { Button } from '@/components/ui/button'
import { PendingCard } from '@/features/pending/pending-card'
import {
  FIRST_PAGE,
  GET_EXTENSION,
  LOADING_PENDING_LABEL,
  LOAD_PENDING_ERROR_TITLE,
  PAGE_BEYOND_END_DESCRIPTION,
  PAGE_BEYOND_END_TITLE,
  PENDING_DESCRIPTION,
  PENDING_EMPTY_DESCRIPTION,
  PENDING_EMPTY_TITLE,
  PENDING_LIST_LABEL,
  PENDING_TITLE,
  pendingSummary,
} from '@/features/pending/pending-copy'
import { usePendingPosts } from '@/features/pending/use-pending-posts'
import { cn } from '@/lib/utils'

function pageFrom(searchParams: URLSearchParams): number {
  const value = Number(searchParams.get('page'))
  return Number.isInteger(value) && value >= 1 ? value : 1
}

/** Posts sent from the browser extension, newest first, while they wait, read, fail or wait for review. */
export function PendingPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const page = pageFrom(searchParams)
  const pending = usePendingPosts(page)
  const resultsRef = useRef<HTMLDivElement>(null)

  const changePage = (next: number) => {
    setSearchParams(next === 1 ? {} : { page: String(next) })
    resultsRef.current?.scrollIntoView?.({ block: 'start' })
  }

  const renderResults = () => {
    if (pending.isError) {
      return (
        <ErrorState
          error={pending.error}
          title={LOAD_PENDING_ERROR_TITLE}
          onRetry={() => void pending.refetch()}
          isRetrying={pending.isFetching}
        />
      )
    }
    if (!pending.data) return <LoadingSkeleton label={LOADING_PENDING_LABEL} count={4} />

    const { tasks, pagination } = pending.data
    if (tasks.length === 0 && page > 1) {
      return (
        <EmptyState
          icon={SearchX}
          title={PAGE_BEYOND_END_TITLE}
          description={PAGE_BEYOND_END_DESCRIPTION}
          action={
            <Button variant="outline" onClick={() => changePage(1)}>
              {FIRST_PAGE}
            </Button>
          }
        />
      )
    }
    if (tasks.length === 0) {
      return (
        <EmptyState
          icon={Inbox}
          title={PENDING_EMPTY_TITLE}
          description={PENDING_EMPTY_DESCRIPTION}
          action={
            <Button asChild>
              <Link to="/extension">{GET_EXTENSION}</Link>
            </Button>
          }
        />
      )
    }

    return (
      <>
        <p role="status" className="pb-3 text-sm text-muted-foreground">
          {pendingSummary(pagination.total)}
        </p>
        <ul
          aria-label={PENDING_LIST_LABEL}
          aria-busy={pending.isPlaceholderData}
          className={cn(
            'divide-y divide-border overflow-hidden rounded-lg border border-border bg-card transition-opacity',
            pending.isPlaceholderData && 'opacity-60',
          )}
        >
          {tasks.map((task) => (
            <PendingCard key={task.id} task={task} />
          ))}
        </ul>
        <Pagination pagination={pagination} onPageChange={changePage} />
      </>
    )
  }

  return (
    <>
      <PageHeader
        title={PENDING_TITLE}
        description={PENDING_DESCRIPTION}
        actions={
          // An empty list has the same link in its place.
          pending.data &&
          pending.data.tasks.length > 0 && (
            <Button asChild variant="outline">
              <Link to="/extension">{GET_EXTENSION}</Link>
            </Button>
          )
        }
      />
      <div ref={resultsRef} className="scroll-mt-4">
        {renderResults()}
      </div>
    </>
  )
}
