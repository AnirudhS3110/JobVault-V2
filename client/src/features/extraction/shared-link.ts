// A job link shared to JobVault (Android's share sheet, or pasted) is not always a clean URL: LinkedIn
// puts it inside a sentence in the shared text. This finds the one link in the shared fields.

import { isPlainHttpUrl } from '@/features/jobs/job-form-schema'
import { JOB_LIMITS } from '@/features/jobs/job-limits'

export interface SharedFields {
  title?: string | null
  text?: string | null
  url?: string | null
}

const LINK_PATTERN = /https?:\/\/[^\s<>"'`]+/gi
const TRAILING_PUNCTUATION = /[.,;:!?)\]}>'"’”]+$/u

/** Whether `value` is a plain http(s) web address within the server's URL limit. */
export function isUsableSharedLink(value: string): boolean {
  return value.length <= JOB_LIMITS.url && isPlainHttpUrl(value)
}

/** The trimmed usable link, or null. */
export function usableSharedLink(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? ''
  return isUsableSharedLink(trimmed) ? trimmed : null
}

function firstLinkIn(text: string): string | null {
  for (const match of text.matchAll(LINK_PATTERN)) {
    const candidate = match[0].replace(TRAILING_PUNCTUATION, '')
    if (isUsableSharedLink(candidate)) return candidate
  }
  return null
}

/**
 * `url` when it is an http(s) address; otherwise the first http(s) address in `url`, `text` or
 * `title`, without trailing punctuation. Only a plain web address within the URL limit is returned.
 */
export function findSharedLink(fields: SharedFields): string | null {
  const wholeUrl = usableSharedLink(fields.url)
  if (wholeUrl !== null) return wholeUrl
  for (const value of [fields.url, fields.text, fields.title]) {
    if (typeof value !== 'string') continue
    const found = firstLinkIn(value)
    if (found !== null) return found
  }
  return null
}

export function sharedFieldsFromSearch(search: string): SharedFields {
  const params = new URLSearchParams(search)
  return { title: params.get('title'), text: params.get('text'), url: params.get('url') }
}

export function sharedLinkFromSearch(search: string): string | null {
  return findSharedLink(sharedFieldsFromSearch(search))
}

/** The `link` parameter of the Add job page when it is usable, otherwise null. */
export function addJobLinkFromSearch(search: string): string | null {
  return usableSharedLink(new URLSearchParams(search).get('link'))
}

export function addJobLinkPath(link: string): string {
  return `/jobs/new?${new URLSearchParams({ link }).toString()}`
}

/** Router state that tells `/jobs/new` the share had no usable link. */
export const SHARE_NOTHING_STATE = { shareFailed: true }
