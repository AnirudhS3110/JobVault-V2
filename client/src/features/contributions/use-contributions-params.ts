import { useCallback } from 'react'
import { useSearchParams } from 'react-router-dom'
import type { ContributionParams, VisibilityFilter } from '@/features/contributions/contributions-api'
import { normalizeQuery, parsePage } from '@/features/jobs/use-explore-params'

function parseFilter(raw: string | null): VisibilityFilter {
  return raw === 'public' || raw === 'community' || raw === 'private' ? raw : 'all'
}

function buildSearch(params: ContributionParams): URLSearchParams {
  const next = new URLSearchParams()
  if (params.q) next.set('q', params.q)
  if (params.visibility !== 'all') next.set('visibility', params.visibility)
  if (params.page > 1) next.set('page', String(params.page))
  return next
}

/**
 * The search text, the visibility filter and the page of My Contributions live in the URL
 * (`?q=&visibility=public|community|private&page=`), like Explore's: a reload, the back button and a shared link all keep
 * them. Changing the search or the filter returns to page 1 and replaces the history entry; a page change adds one.
 * Values that make no sense fall back to the defaults instead of reaching the server.
 */
export function useContributionsParams() {
  const [searchParams, setSearchParams] = useSearchParams()
  const params: ContributionParams = {
    q: normalizeQuery(searchParams.get('q') ?? ''),
    visibility: parseFilter(searchParams.get('visibility')),
    page: parsePage(searchParams.get('page')),
  }
  const { q, visibility } = params

  const setQuery = useCallback(
    (next: string) => setSearchParams(buildSearch({ q: normalizeQuery(next), visibility, page: 1 }), { replace: true }),
    [setSearchParams, visibility],
  )
  const setVisibility = useCallback(
    (next: VisibilityFilter) => setSearchParams(buildSearch({ q, visibility: next, page: 1 }), { replace: true }),
    [setSearchParams, q],
  )
  const setPage = useCallback(
    (next: number) => setSearchParams(buildSearch({ q, visibility, page: next })),
    [setSearchParams, q, visibility],
  )

  return { params, setQuery, setVisibility, setPage }
}
