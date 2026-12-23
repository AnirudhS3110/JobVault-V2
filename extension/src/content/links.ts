/** Finds a post's link, adapted from ScrollCollector (PolyForm Noncommercial 1.0.0) and Riff (MIT). */

import type { LinkSource } from '../types'
import { COMMENT_ID, PERMALINK_LINK, POST_URN_ELEMENT } from './selectors'

export interface FoundLink {
  urn: string | null
  url: string | null
  source: LinkSource
  sure: boolean
}

const POST_URN_RE = /^urn:li:(?:activity|share|ugcPost):\d+$/
const URN_IN_TEXT_RE = /urn:li:(?:activity|share|ugcPost):\d+/
const COMMENT_URN_RE = /urn:li:comment:\((activity|ugcPost|share):(\d+),/
const FEED_UPDATE_RE = /\/feed\/update\/(urn:li:(?:activity|share|ugcPost):\d+)(?:[/?#]|$)/
const POSTS_SLUG_RE = /\/posts\/[^/?#]*-(activity|ugcPost|share)-(\d+)(?:[/?#-]|$)/

function urnFromHref(href: string): string | null {
  let value = href
  try {
    value = decodeURIComponent(href)
  } catch {
    // Keep the raw href if it is not valid percent-encoding.
  }
  const direct = FEED_UPDATE_RE.exec(value)
  if (direct?.[1] && POST_URN_RE.test(direct[1])) return direct[1]
  const slug = POSTS_SLUG_RE.exec(value)
  if (slug?.[1] && slug[2]) return `urn:li:${slug[1]}:${slug[2]}`
  return null
}

function found(urn: string, source: LinkSource, sure = true): FoundLink {
  return { urn, url: `https://www.linkedin.com/feed/update/${urn}`, source, sure }
}

const NONE: FoundLink = { urn: null, url: null, source: 'none', sure: false }

function elementLink(card: Element): FoundLink | null {
  const elements: Element[] = []
  if (card.matches(POST_URN_ELEMENT)) elements.push(card)
  elements.push(...Array.from(card.querySelectorAll(POST_URN_ELEMENT)))
  for (const el of elements) {
    for (const attr of ['data-urn', 'data-id']) {
      const value = el.getAttribute(attr)
      if (!value || value.startsWith('urn:li:comment')) continue
      const match = URN_IN_TEXT_RE.exec(value)
      if (match && POST_URN_RE.test(match[0])) return found(match[0], 'element')
    }
  }
  const anchors: Element[] = []
  if (card.matches(PERMALINK_LINK)) anchors.push(card)
  anchors.push(...Array.from(card.querySelectorAll(PERMALINK_LINK)))
  for (const anchor of anchors) {
    const urn = urnFromHref(anchor.getAttribute('href') ?? '')
    if (urn) return found(urn, 'element')
  }
  return null
}

function commentLink(card: Element): FoundLink | null {
  const comment = card.querySelector(COMMENT_ID)
  if (!comment) return null
  const match = COMMENT_URN_RE.exec(comment.getAttribute('id') ?? '')
  if (!match?.[1] || !match[2]) return null
  return found(`urn:li:${match[1]}:${match[2]}`, 'comment')
}

function addressLink(card: Element): FoundLink | null {
  const location = card.ownerDocument.defaultView?.location ?? window.location
  const urn = urnFromHref(location.pathname + location.search)
  return urn ? found(urn, 'address') : null
}

function pageDataLink(card: Element): FoundLink | null {
  card.dispatchEvent(new CustomEvent('jobvault:post-id', { bubbles: true }))
  const value = card.getAttribute('data-jobvault-id')
  card.removeAttribute('data-jobvault-id')
  if (!value) return null
  const match = /^(own|guess):(.+)$/.exec(value)
  if (!match?.[1] || !match[2] || !POST_URN_RE.test(match[2])) return null
  return found(match[2], 'page-data', match[1] === 'own')
}

/** Element link first, then a comment ID, then the page address, then the in-page reader. */
export function findLink(card: Element): FoundLink {
  return elementLink(card) ?? commentLink(card) ?? addressLink(card) ?? pageDataLink(card) ?? NONE
}
