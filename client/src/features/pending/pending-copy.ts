import type { ExtractionTask } from '@/features/extraction/extraction-schemas'
import { parseWebUrl } from '@/lib/web-url'

// The words of the Pending posts page.

export const PENDING_TITLE = 'Pending posts'
export const PENDING_DESCRIPTION = 'Posts you sent from the browser extension wait here until you review and post them.'
export const PENDING_LIST_LABEL = 'Pending posts'
export const LOADING_PENDING_LABEL = 'Loading pending posts'
export const LOAD_PENDING_ERROR_TITLE = "Couldn't load pending posts"
export const PENDING_EMPTY_TITLE = 'No pending posts yet'
export const PENDING_EMPTY_DESCRIPTION = 'Posts sent from the browser extension wait here.'
export const NO_POSTS_FOR_SITE_TITLE = 'No pending posts from this website'
export const NO_POSTS_FOR_SITE_DESCRIPTION = 'Try another website, or show all pending posts.'
export const SHOW_ALL_SITES = 'All'
export const GET_EXTENSION = 'Get the extension'
export const PAGE_BEYOND_END_TITLE = 'No pending posts on this page'
export const PAGE_BEYOND_END_DESCRIPTION = 'The list is shorter than this page number.'
export const FIRST_PAGE = 'Go to first page'

export const WAITING = 'Waiting'
export const READING = 'Reading'
export const REVIEW = 'Review'
export const REMOVE = 'Remove'
export const REMOVE_CONFIRMED = 'Post removed'
export const REMOVE_FAILED = "Couldn't remove this post"
export const RETRY_FAILED = "Couldn't try again"
export const ENTER_BY_HAND = 'Enter by hand'
export const TRY_AGAIN = 'Try again'
export const ADD_KEY_IN_PROFILE = 'Add a Gemini key in Profile'
export const INCOMPLETE_NOTE = 'The text may be incomplete.'

export function pendingSummary(total: number): string {
  return `${total} ${total === 1 ? 'post' : 'posts'}`
}

function joinParts(parts: readonly (string | null | undefined)[]): string {
  return parts
    .map((part) => part?.trim() ?? '')
    .filter((part) => part !== '')
    .join(' · ')
}

/**
 * How a card is named: the draft's title, company and place; else the captured ones; else the first 80
 * characters of the captured text in quotes with its author; else the host.
 */
export function pendingPostName(task: ExtractionTask): string {
  const draft = task.extractedData
  const fromDraft = joinParts([draft?.title, draft?.company, draft?.location])
  if (fromDraft !== '') return fromDraft

  const captured = task.captured
  const fromCaptured = joinParts([captured?.title, captured?.company, captured?.location])
  if (fromCaptured !== '') return fromCaptured

  const text = (captured?.text ?? '').replace(/\s+/g, ' ').trim()
  if (text !== '') {
    const snippet = text.slice(0, 80)
    const author = captured?.author?.trim() ?? ''
    return `"${snippet}"${author ? ` Post by ${author}` : ''}`
  }

  if (task.sourceUrl) {
    return parseWebUrl(task.sourceUrl)?.host ?? task.sourceUrl
  }
  return 'Post'
}
