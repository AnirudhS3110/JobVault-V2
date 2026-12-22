import { describe, expect, it } from 'vitest'
import { formatDate, formatRelativeDate } from '@/lib/format-date'

describe('formatDate', () => {
  it('shows a stored UTC date as the same day', () => {
    expect(formatDate('2027-01-31T00:00:00.000Z')).toBe('31 Jan 2027')
  })

  it('returns an empty string for text that is not a date', () => {
    expect(formatDate('soon')).toBe('')
    expect(formatDate('')).toBe('')
  })
})

describe('formatRelativeDate', () => {
  const now = Date.parse('2026-12-22T12:00:00.000Z')

  it.each([
    ['2026-12-22T11:59:40.000Z', 'just now'],
    ['2026-12-22T11:55:00.000Z', '5 minutes ago'],
    ['2026-12-22T11:00:00.000Z', '1 hour ago'],
    ['2026-12-21T12:00:00.000Z', '1 day ago'],
    ['2026-12-19T12:00:00.000Z', '3 days ago'],
    ['2026-11-22T12:00:00.000Z', '1 month ago'],
    ['2025-12-25T12:00:00.000Z', '1 year ago'],
    ['2025-12-22T12:00:00.000Z', '1 year ago'],
  ])('%s -> %s', (iso, expected) => {
    expect(formatRelativeDate(iso, now)).toBe(expected)
  })

  it('returns an empty string for text that is not a date', () => {
    expect(formatRelativeDate('soon', now)).toBe('')
    expect(formatRelativeDate('', now)).toBe('')
  })
})
