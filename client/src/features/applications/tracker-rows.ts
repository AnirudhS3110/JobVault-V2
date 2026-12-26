import type { TrackedApplication } from '@/features/applications/application-schemas'
import { isJobSite, JOB_SITES, type JobSite } from '@/lib/job-sites'
import { APPLICATION_STATUSES, type ApplicationStatus } from '@/types/application-status'

/** The columns the tracker table can be sorted by. */
export type SortKey = 'title' | 'company' | 'salary' | 'location' | 'status' | 'savedAt' | 'closingDate' | 'appliedAt'
export type SortDirection = 'asc' | 'desc'
export interface SortState {
  key: SortKey
  direction: SortDirection
}

/** The records of each status, as the lanes loaded them. A lane that has not loaded yet is simply missing. */
export type RecordsByStatus = Partial<Record<ApplicationStatus, readonly TrackedApplication[]>>

const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true })

/** All loaded records in one list, the most recent status change first (the order the lanes had). */
export function flattenLanes(lanes: RecordsByStatus): TrackedApplication[] {
  const seen = new Set<string>()
  return APPLICATION_STATUSES.flatMap((status) => lanes[status] ?? [])
    .filter((record) => !seen.has(record.id) && !!seen.add(record.id))
    .sort((a, b) => Date.parse(b.statusUpdatedAt) - Date.parse(a.statusUpdatedAt))
}

/** A row's website: its job's site, or OTHER when the job is gone or its site is unknown. */
export function rowSite(row: TrackedApplication): JobSite {
  const site = row.job?.site
  return isJobSite(site) ? site : 'OTHER'
}

/**
 * The rows with `status` (every row for `null`) whose title, company or location contains `query`,
 * ignoring case, and whose website is one of `sites` when any is chosen.
 */
export function filterRows(
  rows: readonly TrackedApplication[],
  status: ApplicationStatus | null,
  query: string,
  sites: readonly JobSite[] = [],
): TrackedApplication[] {
  const needle = query.trim().toLowerCase()
  return rows.filter((row) => {
    if (status !== null && row.status !== status) return false
    if (sites.length > 0 && !sites.includes(rowSite(row))) return false
    if (needle === '') return true
    const { job } = row
    return [job?.title, job?.company, job?.location].some((text) => text?.toLowerCase().includes(needle))
  })
}

/** Website options with counts for the given rows, in JOB_SITES order; a chosen one stays at 0. */
export function siteOptionsFor(
  rows: readonly TrackedApplication[],
  selected: readonly JobSite[] = [],
): { value: JobSite; count: number }[] {
  const counts = new Map<JobSite, number>()
  for (const row of rows) {
    const site = rowSite(row)
    counts.set(site, (counts.get(site) ?? 0) + 1)
  }
  const chosen = new Set(selected)
  return JOB_SITES.map((value) => ({ value, count: counts.get(value) ?? 0 })).filter(
    (option) => option.count > 0 || chosen.has(option.value),
  )
}

type SortValue = string | number | null

function sortValue(row: TrackedApplication, key: SortKey): SortValue {
  switch (key) {
    case 'title':
      return row.job?.title ?? null
    case 'company':
      return row.job?.company ?? null
    case 'salary':
      return row.job?.salary || null
    case 'location':
      return row.job?.location || null
    case 'status':
      return APPLICATION_STATUSES.indexOf(row.status)
    case 'savedAt':
      return toTime(row.savedAt)
    case 'closingDate':
      return toTime(row.job?.closingDate)
    case 'appliedAt':
      return toTime(row.appliedAt)
  }
}

function toTime(value: string | null | undefined): number | null {
  if (!value) return null
  const time = Date.parse(value)
  return Number.isNaN(time) ? null : time
}

function compare(a: SortValue, b: SortValue): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b
  return collator.compare(String(a), String(b))
}

/** The rows sorted by one column (stable). A row with no value there goes last, whichever way it is sorted. */
export function sortRows(rows: readonly TrackedApplication[], sort: SortState | null): TrackedApplication[] {
  if (sort === null) return [...rows]
  const sign = sort.direction === 'asc' ? 1 : -1
  return [...rows].sort((a, b) => {
    const left = sortValue(a, sort.key)
    const right = sortValue(b, sort.key)
    if (left === null || right === null) return left === right ? 0 : left === null ? 1 : -1
    return sign * compare(left, right)
  })
}

/** What a click on a column header does: a new column sorts up, the same column again down, and a third time clears it. */
export function nextSort(current: SortState | null, key: SortKey): SortState | null {
  if (current?.key !== key) return { key, direction: 'asc' }
  return current.direction === 'asc' ? { key, direction: 'desc' } : null
}

/** The columns the tracker can be sorted by, in the order the table and the sort select show them. */
export const SORT_KEYS: readonly SortKey[] = ['title', 'company', 'salary', 'location', 'status', 'savedAt', 'closingDate', 'appliedAt']

function isSortKey(value: string): value is SortKey {
  return (SORT_KEYS as readonly string[]).includes(value)
}

/** The value of the "Sort by" select for a sort state (`""` for the default order). */
export function sortToSelectValue(sort: SortState | null): string {
  return sort ? `${sort.key}:${sort.direction}` : ''
}

/** Reads the "Sort by" select's value; anything unknown falls back to the default order. */
export function sortFromSelectValue(value: string): SortState | null {
  const [key, direction, extra] = value.split(':')
  if (extra !== undefined || !key || !isSortKey(key) || (direction !== 'asc' && direction !== 'desc')) return null
  return { key, direction }
}
