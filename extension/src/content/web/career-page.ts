/** A company page that describes its jobs in its text (design item 4). */

import { readText } from '../read-text'
import { cleanAddress } from './addresses'
import { isHiringPost } from '../hiring'
import { readMainText } from './page-text'

const CAREER_TEXT_RE =
  /\b(?:careers?|jobs?|hiring|vacanc(?:y|ies)|openings?|open\s+(?:roles|positions)|join\s+(?:our\s+|us)|work\s+(?:with|for)\s+us)\b/i

export interface CareerPageDraft {
  address: string
  text: string
}

function aboutCareers(url: URL): boolean {
  let path = url.pathname
  try {
    path = decodeURIComponent(path)
  } catch {
    // Keep the raw path if it is not valid percent-encoding.
  }
  const words = `${url.hostname} ${path}`.replace(/[^a-z0-9]+/gi, ' ')
  return CAREER_TEXT_RE.test(words)
}

export function readCareerPage(root: Document, url: URL): CareerPageDraft | null {
  const address = cleanAddress(url.href, url.href)
  if (!address) return null
  const title = root.title ?? ''
  const headings = Array.from(root.querySelectorAll('h1')).map((heading) => readText(heading))
  if (!aboutCareers(url) && !CAREER_TEXT_RE.test(title) && !headings.some((text) => CAREER_TEXT_RE.test(text))) {
    return null
  }
  const text = readMainText(root)
  if (!isHiringPost(text)) return null
  return { address, text }
}
