import { describe, expect, it } from 'vitest'
import type { TrackedApplication } from '@/features/applications/application-schemas'
import { SORT_KEYS, filterRows, flattenLanes, nextSort, sortFromSelectValue, sortRows, sortToSelectValue } from '@/features/applications/tracker-rows'
import { makeJob } from '@/test/jobs-handlers'

function row(id: string, overrides: Partial<TrackedApplication> = {}, job: Parameters<typeof makeJob>[0] | null = {}): TrackedApplication {
  return {
    id,
    jobId: `job-${id}`,
    status: 'APPLIED',
    savedAt: '2026-12-01T00:00:00.000Z',
    appliedAt: null,
    statusUpdatedAt: '2026-12-01T00:00:00.000Z',
    notes: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    availability: job ? { state: 'AVAILABLE', reason: null } : { state: 'REMOVED', reason: null },
    job: job ? makeJob({ id: `job-${id}`, ...job }) : null,
    ...overrides,
  }
}

const ids = (rows: TrackedApplication[]) => rows.map((item) => item.id)

describe('flattenLanes', () => {
  it('puts every lane in one list, the latest status change first', () => {
    const rows = flattenLanes({
      SAVED: [row('a', { status: 'SAVED', statusUpdatedAt: '2026-12-02T00:00:00.000Z' })],
      APPLIED: [row('b', { statusUpdatedAt: '2026-12-05T00:00:00.000Z' }), row('c', { statusUpdatedAt: '2026-12-01T00:00:00.000Z' })],
      OFFER: [row('d', { status: 'OFFER', statusUpdatedAt: '2026-12-03T00:00:00.000Z' })],
    })
    expect(ids(rows)).toEqual(['b', 'd', 'a', 'c'])
  })

  it('lists a record that sits in two lanes (it moved between page loads) once', () => {
    const rows = flattenLanes({ SAVED: [row('a')], APPLIED: [row('a')] })
    expect(ids(rows)).toEqual(['a'])
  })

  it('copes with lanes that have not loaded', () => {
    expect(flattenLanes({})).toEqual([])
  })
})

describe('filterRows', () => {
  const rows = [
    row('a', { status: 'SAVED' }, { title: 'Backend Engineer', company: 'Acme', location: 'Remote' }),
    row('b', { status: 'APPLIED' }, { title: 'Designer', company: 'Globex', location: 'Berlin' }),
    row('c', { status: 'APPLIED' }, null),
  ]

  it('keeps everything for no status and no search', () => {
    expect(ids(filterRows(rows, null, '  '))).toEqual(['a', 'b', 'c'])
  })

  it('keeps one status', () => {
    expect(ids(filterRows(rows, 'APPLIED', ''))).toEqual(['b', 'c'])
  })

  it('searches title, company and location, ignoring case', () => {
    expect(ids(filterRows(rows, null, 'engineer'))).toEqual(['a'])
    expect(ids(filterRows(rows, null, 'GLOBEX'))).toEqual(['b'])
    expect(ids(filterRows(rows, null, 'berlin'))).toEqual(['b'])
  })

  it('combines the status and the search', () => {
    expect(ids(filterRows(rows, 'SAVED', 'globex'))).toEqual([])
  })

  it('never matches a job the person cannot see', () => {
    expect(ids(filterRows(rows, null, 'job'))).toEqual([])
  })

  it('filters by website and counts a job that is no longer available as OTHER', () => {
    const withSites = [
      row('a', {}, { site: 'LINKEDIN' }),
      row('b', {}, { site: 'NAUKRI' }),
      row('c', {}, null),
    ]
    expect(ids(filterRows(withSites, null, '', ['LINKEDIN']))).toEqual(['a'])
    expect(ids(filterRows(withSites, null, '', ['OTHER']))).toEqual(['c'])
    expect(ids(filterRows(withSites, null, '', ['NAUKRI', 'OTHER']))).toEqual(['b', 'c'])
  })
})

describe('sortRows', () => {
  const rows = [
    row('a', {}, { title: 'beta', salary: null, closingDate: '2026-12-20T00:00:00.000Z' }),
    row('b', { appliedAt: '2026-12-03T00:00:00.000Z', status: 'OFFER' }, { title: 'Alpha', salary: '$90k', closingDate: null }),
    row('c', { appliedAt: '2026-12-02T00:00:00.000Z', status: 'SAVED' }, { title: 'gamma', salary: '$80k', closingDate: '2026-12-10T00:00:00.000Z' }),
  ]

  it('keeps the order when there is no sort, without touching the input', () => {
    const copy = [...rows]
    expect(ids(sortRows(rows, null))).toEqual(['a', 'b', 'c'])
    expect(rows).toEqual(copy)
  })

  it('sorts text ignoring case, both ways', () => {
    expect(ids(sortRows(rows, { key: 'title', direction: 'asc' }))).toEqual(['b', 'a', 'c'])
    expect(ids(sortRows(rows, { key: 'title', direction: 'desc' }))).toEqual(['c', 'a', 'b'])
  })

  it('sorts dates by time and puts rows without one last, whichever way', () => {
    expect(ids(sortRows(rows, { key: 'appliedAt', direction: 'asc' }))).toEqual(['c', 'b', 'a'])
    expect(ids(sortRows(rows, { key: 'appliedAt', direction: 'desc' }))).toEqual(['b', 'c', 'a'])
    expect(ids(sortRows(rows, { key: 'closingDate', direction: 'asc' }))).toEqual(['c', 'a', 'b'])
    expect(ids(sortRows(rows, { key: 'closingDate', direction: 'desc' }))).toEqual(['a', 'c', 'b'])
  })

  it('puts a missing salary last and a job that is gone last', () => {
    const withGone = [...rows, row('z', {}, null)]
    expect(ids(sortRows(withGone, { key: 'salary', direction: 'asc' }))).toEqual(['c', 'b', 'a', 'z'])
    expect(ids(sortRows(withGone, { key: 'title', direction: 'desc' }))).toEqual(['c', 'a', 'b', 'z'])
  })

  it('sorts status in pipeline order, not alphabetically', () => {
    expect(ids(sortRows(rows, { key: 'status', direction: 'asc' }))).toEqual(['c', 'a', 'b'])
  })
})

describe('nextSort', () => {
  it('goes up, then down, then off, and starts over on another column', () => {
    const up = nextSort(null, 'title')
    expect(up).toEqual({ key: 'title', direction: 'asc' })
    const down = nextSort(up, 'title')
    expect(down).toEqual({ key: 'title', direction: 'desc' })
    expect(nextSort(down, 'title')).toBeNull()
    expect(nextSort(down, 'company')).toEqual({ key: 'company', direction: 'asc' })
  })
})

describe('sort select values', () => {
  it('round-trips every column in both directions', () => {
    for (const key of SORT_KEYS) {
      for (const direction of ['asc', 'desc'] as const) {
        const sort = { key, direction }
        expect(sortFromSelectValue(sortToSelectValue(sort))).toEqual(sort)
      }
    }
  })

  it('reads the default order and ignores anything unknown', () => {
    expect(sortToSelectValue(null)).toBe('')
    expect(sortFromSelectValue('')).toBeNull()
    expect(sortFromSelectValue('nope:asc')).toBeNull()
    expect(sortFromSelectValue('title:sideways')).toBeNull()
    expect(sortFromSelectValue('title')).toBeNull()
    expect(sortFromSelectValue('title:asc:extra')).toBeNull()
  })
})
