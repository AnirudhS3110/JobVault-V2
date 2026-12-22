const dateFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

/**
 * "31 Jan 2027". Dates are read in UTC: a closing date is stored as midnight UTC and must show the same day
 * everywhere. Returns an empty string for text that is not a date, so a bad value never crashes a render.
 */
export function formatDate(iso: string): string {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? '' : dateFormat.format(date)
}

const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS
const DAY_MS = 24 * HOUR_MS

/** "3 days ago" for a posted date, measured from `now`. Empty when the text is not a date. */
export function formatRelativeDate(iso: string, now: number = Date.now()): string {
  const time = new Date(iso).getTime()
  if (Number.isNaN(time) || formatDate(iso) === '') return ''
  const diff = Math.max(0, now - time)
  if (diff < MINUTE_MS) return 'just now'
  const minutes = Math.floor(diff / MINUTE_MS)
  if (diff < HOUR_MS) return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'} ago`
  const hours = Math.floor(diff / HOUR_MS)
  if (diff < DAY_MS) return `${hours} ${hours === 1 ? 'hour' : 'hours'} ago`
  const days = Math.floor(diff / DAY_MS)
  if (days < 30) return `${days} ${days === 1 ? 'day' : 'days'} ago`
  const months = Math.floor(days / 30)
  if (months < 12) return `${months} ${months === 1 ? 'month' : 'months'} ago`
  const years = Math.max(1, Math.floor(days / 365))
  return `${years} ${years === 1 ? 'year' : 'years'} ago`
}
