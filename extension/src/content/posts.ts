/** Feed post discovery and reading, adapted from ScrollCollector (PolyForm Noncommercial 1.0.0). */

import type { Audience } from '../types'
import { readAudience } from './audience'
import { readText } from './read-text'
import {
  AUTHOR_LABEL,
  AUTHOR_LABEL_RE,
  FEED_CARD,
  FEED_CARD_LEGACY,
  FEED_JOB_LINK,
  FEED_TEXT,
  FEED_TEXT_LEGACY,
  JOBS_MODULE,
} from './selectors'

export interface FeedPostDraft {
  kind: 'POST' | 'JOB'
  text: string
  author: string | null
  attachedJobId: string | null
  audience: Audience
}

function isOutermost(el: Element, all: Element[]): boolean {
  return !all.some((other) => other !== el && other.contains(el))
}

/** Feed cards on the page: 2026 componentkey cards plus the older markup, outermost only. */
export function findFeedCards(root: Document): Element[] {
  const newer = Array.from(root.querySelectorAll(FEED_CARD))
  const newerSet = new Set(newer)
  const legacy = Array.from(root.querySelectorAll(FEED_CARD_LEGACY)).filter((el) => {
    if (el.closest(FEED_CARD)) return false
    return !Array.from(el.querySelectorAll(FEED_CARD)).some((child) => newerSet.has(child))
  })
  const all = [...newer, ...legacy]
    .filter((el) => {
      if (el.matches(JOBS_MODULE) || el.closest(JOBS_MODULE) || el.querySelector(JOBS_MODULE)) return false
      return true
    })
    .sort((a, b) => (a === b ? 0 : a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))
  return all.filter((el) => isOutermost(el, all))
}

function readAuthor(card: Element): string | null {
  const labels: Element[] = []
  if (card.matches(AUTHOR_LABEL)) labels.push(card)
  labels.push(...Array.from(card.querySelectorAll(AUTHOR_LABEL)))
  for (const el of labels) {
    const match = AUTHOR_LABEL_RE.exec(el.getAttribute('aria-label') ?? '')
    if (match?.[1]) return match[1].trim()
  }
  return null
}

function attachedJobIdOf(card: Element): string | null {
  const link = card.matches(FEED_JOB_LINK) ? card : card.querySelector(FEED_JOB_LINK)
  const href = link?.getAttribute('href') ?? ''
  const match = /\/jobs\/view\/(\d+)/.exec(href)
  return match?.[1] ?? null
}

export function readFeedCard(card: Element): FeedPostDraft | null {
  const textEl =
    card.querySelector(FEED_TEXT) ??
    (card.matches(FEED_TEXT_LEGACY) ? card : card.querySelector(FEED_TEXT_LEGACY))
  if (!textEl) return null
  const text = readText(textEl)
  if (!text) return null
  const attachedJobId = attachedJobIdOf(card)
  return {
    kind: attachedJobId ? 'JOB' : 'POST',
    text,
    author: readAuthor(card),
    attachedJobId,
    audience: readAudience(card),
  }
}
