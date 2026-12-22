import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useCallback } from 'react'
import { useSearchParams } from 'react-router-dom'
import { contactKeys, fetchContacts, type ContactsParams } from '@/features/contacts/contacts-api'
import { normalizeQuery, parsePage } from '@/features/jobs/use-explore-params'

/** `q` and `page` in the URL the same way Explore keeps them. */
export function parseContactsParams(searchParams: URLSearchParams): ContactsParams {
  return { q: normalizeQuery(searchParams.get('q') ?? ''), page: parsePage(searchParams.get('page')) }
}

export function buildContactsSearch(params: ContactsParams): URLSearchParams {
  const next = new URLSearchParams()
  if (params.q) next.set('q', params.q)
  if (params.page > 1) next.set('page', String(params.page))
  return next
}

/**
 * The search and page live in the URL, so a reload, the back button and a shared link keep them. A search replaces
 * the history entry and resets to page 1; a page change adds one. Unknown values are dropped instead of sent.
 */
export function useContactsParams() {
  const [searchParams, setSearchParams] = useSearchParams()
  const params = parseContactsParams(searchParams)

  const update = useCallback(
    (change: (current: ContactsParams) => ContactsParams, options?: { replace?: boolean }) => {
      setSearchParams((previous) => buildContactsSearch(change(parseContactsParams(previous))), options)
    },
    [setSearchParams],
  )

  const setQuery = useCallback(
    (next: string) => update((current) => ({ ...current, q: normalizeQuery(next), page: 1 }), { replace: true }),
    [update],
  )

  const setPage = useCallback(
    (next: number) => update((current) => ({ ...current, page: Number.isSafeInteger(next) && next >= 1 ? next : 1 })),
    [update],
  )

  return { params, setQuery, setPage }
}

/** One page of companies and their contacts. The previous page stays on screen while the next one loads. */
export function useContacts(params: ContactsParams) {
  return useQuery({
    queryKey: contactKeys.list(params),
    queryFn: ({ signal }) => fetchContacts(params, signal),
    placeholderData: keepPreviousData,
    staleTime: 0,
  })
}
