import { useCallback } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  appendExploreFilters,
  DURATION_MAX,
  DURATION_MIN,
  EXPERIENCE_MAX,
  EXPERIENCE_MIN,
  parseExploreFilters,
  withFilterValue,
  type ExploreFilters,
  type ExploreParams,
  type FilterListName,
  type JobType,
  type PostedWithin,
  type SalaryBand,
  type SortOption,
  type StipendBand,
  type WorkMode,
} from '@/features/jobs/explore-filters'
import { isDepartment } from '@/features/jobs/job-departments'
import { SEARCH_MAX_LENGTH } from '@/features/jobs/jobs-copy'
import { isJobSite, JOB_SITES, type JobSite } from '@/lib/job-sites'

export type { ExploreParams } from '@/features/jobs/explore-filters'

/** What is sent as `q`: trimmed and cut to the server's limit; empty means no search. */
export function normalizeQuery(text: string): string {
  return text.trim().slice(0, SEARCH_MAX_LENGTH).trim()
}

/** The page number in `?page=`; anything that is not a whole number of 1 or more is page 1. */
export function parsePage(raw: string | null): number {
  const page = Number(raw)
  return raw !== null && Number.isSafeInteger(page) && page >= 1 ? page : 1
}

/** Every query parameter this hook reads and writes, in a stable order. */
export function parseExploreParams(searchParams: URLSearchParams): ExploreParams {
  return {
    q: normalizeQuery(searchParams.get('q') ?? ''),
    page: parsePage(searchParams.get('page')),
    ...parseExploreFilters(searchParams),
  }
}

export function buildExploreSearch(params: ExploreParams): URLSearchParams {
  const next = new URLSearchParams()
  if (params.q) next.set('q', params.q)
  appendExploreFilters(next, params)
  if (params.page > 1) next.set('page', String(params.page))
  return next
}

function withFilter<K extends keyof ExploreFilters>(current: ExploreParams, key: K, value: ExploreFilters[K] | undefined): ExploreParams {
  const next: ExploreParams = { ...current, page: 1 }
  if (value === undefined) delete next[key]
  else Object.assign(next, { [key]: value })
  return next
}

/**
 * The Explore search, filters, sort and page live in the URL under the API's names, so a reload, the back button
 * and a shared link all keep them. A search replaces the history entry; changing a filter, sort or the page resets
 * to page 1. Values the client does not know (`?page=abc`, `?department=UNKNOWN`) are dropped instead of being sent.
 */
export function useExploreParams() {
  const [searchParams, setSearchParams] = useSearchParams()
  const params = parseExploreParams(searchParams)

  const update = useCallback(
    (change: (current: ExploreParams) => ExploreParams, options?: { replace?: boolean }) => {
      setSearchParams((previous) => buildExploreSearch(change(parseExploreParams(previous))), options)
    },
    [setSearchParams],
  )

  const setQuery = useCallback(
    (next: string) => update((current) => ({ ...current, q: normalizeQuery(next), page: 1 }), { replace: true }),
    [update],
  )

  const setPage = useCallback((next: number) => update((current) => ({ ...current, page: next })), [update])

  const toggleFilter = useCallback(
    (name: FilterListName, value: string, selected: boolean) =>
      update((current) => {
        switch (name) {
          case 'department':
            if (!isDepartment(value)) return current
            return withFilter(current, 'department', withFilterValue(current.department, value, selected))
          case 'workMode':
            return withFilter(current, 'workMode', withFilterValue(current.workMode, value as WorkMode, selected))
          case 'site': {
            if (!isJobSite(value)) return current
            return withFilter(current, 'site', withFilterValue(current.site, value, selected))
          }
          case 'jobType':
            return withFilter(current, 'jobType', withFilterValue(current.jobType, value as JobType, selected))
          case 'salary':
            return withFilter(current, 'salary', withFilterValue(current.salary, value as SalaryBand, selected))
          case 'stipend':
            return withFilter(current, 'stipend', withFilterValue(current.stipend, value as StipendBand, selected))
          case 'location':
          case 'skill':
            return withFilter(current, name, withFilterValue(current[name], value, selected))
          case 'duration': {
            if (!/^\d+$/.test(value)) return current
            const months = Number(value)
            if (months < DURATION_MIN || months > DURATION_MAX) return current
            return withFilter(current, 'duration', withFilterValue(current.duration, months, selected))
          }
          default:
            return current
        }
      }, { replace: true }),
    [update],
  )

  const setSites = useCallback(
    (next: readonly JobSite[]) => {
      const chosen = new Set(next.filter(isJobSite))
      const ordered = JOB_SITES.filter((site) => chosen.has(site))
      update((current) => withFilter(current, 'site', ordered.length > 0 ? ordered : undefined), { replace: true })
    },
    [update],
  )

  const setExperience = useCallback(
    (value: number | null) =>
      update(
        (current) => {
          if (value === null) return withFilter(current, 'experience', undefined)
          if (!Number.isInteger(value) || value < EXPERIENCE_MIN || value > EXPERIENCE_MAX) return current
          return withFilter(current, 'experience', value)
        },
        { replace: true },
      ),
    [update],
  )

  const setPostedWithin = useCallback(
    (value: PostedWithin | null) => update((current) => withFilter(current, 'postedWithin', value ?? undefined), { replace: true }),
    [update],
  )

  const setOpenOnly = useCallback(
    (checked: boolean) => update((current) => withFilter(current, 'openOnly', checked ? true : undefined), { replace: true }),
    [update],
  )

  const setSort = useCallback(
    (value: SortOption) => update((current) => withFilter(current, 'sort', value === 'closing' ? 'closing' : undefined), { replace: true }),
    [update],
  )

  const clearAll = useCallback(
    () =>
      update((current) => ({
        q: current.q,
        ...(current.sort ? { sort: current.sort } : {}),
        page: 1,
      }), { replace: true }),
    [update],
  )

  return { params, setQuery, setPage, toggleFilter, setSites, setExperience, setPostedWithin, setOpenOnly, setSort, clearAll }
}
