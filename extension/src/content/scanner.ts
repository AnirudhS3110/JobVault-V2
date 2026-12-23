/**
 * LinkedIn page scanner. One MutationObserver; the feed is read as soon as it changes, at most
 * every 100 ms, so that a post is read even when it is scrolled past quickly. Remembers posts in memory
 * (WeakMap by card element, never marks in the page). Adapted from ScrollCollector's observer
 * and expansion re-check (PolyForm Noncommercial 1.0.0).
 */

import { emptyStats, type CollectedPost, type ScanStats } from '../types'
import { isHiringPost } from './hiring'
import { collectJobs, createJobMemory } from './jobs'
import { findLink } from './links'
import { findFeedCards, readFeedCard } from './posts'
import { fitText } from './read-text'
import { ANY_FEED_CARD } from './selectors'

export interface ScannerOptions {
  root: Document
  onPosts: (posts: CollectedPost[], stats: ScanStats) => void
}

export interface Scanner {
  start(): void
  stop(): void
  cardCount(): number
}

const FEED_GAP_MS = 100
/** The Jobs section fills in its cards bit by bit, so it is read a little later. */
const JOBS_DELAY_MS = 250
/** How long a post without a link is looked at again before it is taken without one. */
const LINK_WAIT_MS = 250
const GROWTH_MIN = 20
const MAX_GREW = 20

interface CardState {
  fingerprint: string
  key: string
}

/** A post that was read before LinkedIn showed its link. */
interface WaitingPost {
  fingerprint: string
  post: CollectedPost
  since: number
}

function hashText(text: string): string {
  const normalized = text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 400)
  let h1 = 5381
  let h2 = 0x811c9dc5
  for (let i = 0; i < normalized.length; i += 1) {
    const code = normalized.charCodeAt(i)
    h1 = ((h1 << 5) + h1 + code) | 0
    h2 ^= code
    h2 = Math.imul(h2, 0x01000193)
  }
  return `${(h1 >>> 0).toString(36)}${(h2 >>> 0).toString(36)}`
}

/** The same post, even when its text was shortened before or edited since. */
function startsAlike(a: string, b: string): boolean {
  const opening = (text: string) => text.replace(/\s+/g, ' ').slice(0, 60)
  return opening(a) === opening(b)
}

function jobLinkUrl(id: string): string {
  return `https://www.linkedin.com/jobs/view/${id}/`
}

export function createScanner(options: ScannerOptions): Scanner {
  const { root, onPosts } = options
  const stats = emptyStats()
  const cardState = new WeakMap<Element, CardState>()
  const emitted = new Map<string, CollectedPost>()
  const urnOwner = new Map<string, string>()
  const jobsMemory = createJobMemory()
  /** Cards with a change since the last look. The others are not read again. */
  const changed = new Set<Element>()
  /** Posts without a job offer that were counted already. */
  const otherPosts = new Set<string>()
  const waiting = new Map<Element, WaitingPost>()
  let observer: MutationObserver | null = null
  let timer: ReturnType<typeof setTimeout> | null = null
  let started = false
  let stopped = false
  let lastCardCount = 0
  let reported = ''
  let lastFlush = 0

  const recordGrew = (before: number, after: number) => {
    // A job card has no text until the job is opened: that is not "see more".
    if (before === 0) return
    if (stats.grew.length >= MAX_GREW) stats.grew.shift()
    stats.grew.push({ before, after })
  }

  const recordNewPost = (post: CollectedPost) => {
    stats.seen += 1
    if (post.kind === 'JOB') stats.jobs += 1
    stats.links[post.linkSource] += 1
    stats.audience[post.audience] += 1
    if (post.cutOff) stats.cutOff += 1
  }

  const emitGrowth = (existing: CollectedPost, updated: CollectedPost, out: CollectedPost[]) => {
    recordGrew(existing.text.length, updated.text.length)
    emitted.set(updated.key, updated)
    out.push(updated)
  }

  const collectPost = (card: Element, fingerprint: string, post: CollectedPost, out: CollectedPost[]) => {
    waiting.delete(card)
    cardState.set(card, { fingerprint, key: post.key })
    if (emitted.has(post.key)) return
    stats.hiring += 1
    recordNewPost(post)
    emitted.set(post.key, post)
    out.push(post)
  }

  const processFeed = (out: CollectedPost[], initial: boolean) => {
    const cards = findFeedCards(root)
    lastCardCount = cards.length
    const now = Date.now()
    for (const [card, { fingerprint, post }] of [...waiting]) {
      // Gone from the page: its link can no longer be found.
      if (!card.isConnected) collectPost(card, fingerprint, post, out)
    }
    for (const card of cards) {
      if (cardState.has(card) && !changed.has(card) && !waiting.has(card)) continue
      const draft = readFeedCard(card)
      if (!draft) continue
      const fingerprint = `${draft.kind}|${draft.attachedJobId ?? ''}|${draft.author ?? ''}|${draft.audience}|${draft.text}`
      const previous = cardState.get(card)
      const held = waiting.get(card)
      // LinkedIn put another post into the same card.
      if (held && held.fingerprint !== fingerprint) collectPost(card, held.fingerprint, held.post, out)
      else if (previous && previous.fingerprint === fingerprint) continue

      if (draft.kind === 'JOB' && draft.attachedJobId) {
        const fitted = fitText(draft.text)
        const key = `job:${draft.attachedJobId}`
        const existing = emitted.get(key)
        if (existing) {
          if (fitted.text.length > existing.text.length + GROWTH_MIN) {
            const updated: CollectedPost = {
              ...existing,
              text: fitted.text,
              cutOff: true,
              author: draft.author ?? existing.author,
              audience: draft.audience,
            }
            emitGrowth(existing, updated, out)
          }
          cardState.set(card, { fingerprint, key })
          continue
        }
        const post: CollectedPost = {
          key,
          kind: 'JOB',
          url: jobLinkUrl(draft.attachedJobId),
          linkSource: 'element',
          text: fitted.text,
          cutOff: true,
          author: draft.author,
          title: null,
          company: null,
          location: null,
          audience: draft.audience,
          collectedAt: Date.now(),
        }
        recordNewPost(post)
        emitted.set(key, post)
        out.push(post)
        cardState.set(card, { fingerprint, key })
        continue
      }

      if (!isHiringPost(draft.text)) {
        const id = hashText(draft.text)
        if (!otherPosts.has(id)) stats.seen += 1
        otherPosts.add(id)
        cardState.set(card, { fingerprint, key: '' })
        continue
      }

      const fitted = fitText(draft.text)
      const found = findLink(card)
      let link = found
      if (link.urn) {
        const owner = urnOwner.get(link.urn)
        if (owner !== undefined && !startsAlike(owner, fitted.text)) {
          link = { urn: null, url: null, source: 'none', sure: false }
        } else if (owner === undefined) {
          urnOwner.set(link.urn, fitted.text)
        }
      }
      const key = link.urn ? `post:${link.urn}` : `text:${hashText(fitted.text)}`
      const existing = emitted.get(key)
      if (existing) {
        if (fitted.text.length > existing.text.length + GROWTH_MIN) {
          const updated: CollectedPost = {
            ...existing,
            text: fitted.text,
            cutOff: fitted.cutOff,
            author: draft.author ?? existing.author,
            audience: draft.audience,
          }
          emitGrowth(existing, updated, out)
          if (link.urn) urnOwner.set(link.urn, fitted.text)
        }
        cardState.set(card, { fingerprint, key })
        continue
      }

      const post: CollectedPost = {
        key,
        kind: 'POST',
        url: link.url,
        linkSource: link.source,
        text: fitted.text,
        cutOff: fitted.cutOff,
        author: draft.author,
        title: null,
        company: null,
        location: null,
        audience: draft.audience,
        collectedAt: now,
      }
      if (!post.url && !initial) {
        const since = held?.fingerprint === fingerprint ? held.since : now
        if (now - since < LINK_WAIT_MS) {
          waiting.set(card, { fingerprint, post, since })
          continue
        }
      }
      collectPost(card, fingerprint, post, out)
    }
  }

  const processJobs = (out: CollectedPost[]) => {
    const win = root.defaultView ?? window
    const entries = collectJobs(root, new URL(win.location.href), jobsMemory)
    lastCardCount = entries.length
    for (const entry of entries) {
      const key = `job:${entry.id}`
      const fitted = fitText(entry.text)
      const existing = emitted.get(key)
      if (existing) {
        if (fitted.text.length > existing.text.length + GROWTH_MIN) {
          const updated: CollectedPost = {
            ...existing,
            text: fitted.text,
            cutOff: fitted.cutOff,
            title: entry.title ?? existing.title,
            company: entry.company ?? existing.company,
            location: entry.location ?? existing.location,
            audience: entry.audience,
          }
          emitGrowth(existing, updated, out)
        }
        continue
      }
      const post: CollectedPost = {
        key,
        kind: 'JOB',
        url: jobLinkUrl(entry.id),
        linkSource: 'element',
        text: fitted.text,
        cutOff: entry.cutOff || fitted.cutOff,
        author: null,
        title: entry.title,
        company: entry.company,
        location: entry.location,
        audience: entry.audience,
        collectedAt: Date.now(),
      }
      recordNewPost(post)
      emitted.set(key, post)
      out.push(post)
    }
  }

  const onJobsPage = (): boolean => {
    const { pathname } = (root.defaultView ?? window).location
    return pathname === '/jobs' || pathname.startsWith('/jobs/')
  }

  const flush = (initial: boolean) => {
    if (stopped) return
    lastFlush = Date.now()
    const out: CollectedPost[] = []
    if (onJobsPage()) {
      // Posts that were waiting on the feed the person just left.
      for (const [card, { fingerprint, post }] of [...waiting]) collectPost(card, fingerprint, post, out)
      processJobs(out)
    } else {
      processFeed(out, initial)
    }
    changed.clear()
    if (waiting.size > 0) schedule()
    // Also when nothing was collected, so that the popup knows whether posts are recognised here.
    const numbers = `${lastCardCount}|${stats.seen}`
    if (initial || out.length > 0 || numbers !== reported) onPosts(out, stats)
    reported = numbers
  }

  /** Reads the feed at once when it was quiet, and otherwise as soon as the gap is over. */
  const schedule = () => {
    if (timer !== null || !started || stopped) return
    const delay = onJobsPage() ? JOBS_DELAY_MS : lastFlush + FEED_GAP_MS - Date.now()
    if (delay <= 0) {
      flush(false)
      return
    }
    timer = setTimeout(() => {
      timer = null
      flush(false)
    }, delay)
  }

  return {
    start() {
      if (started) return
      started = true
      stopped = false
      observer = new MutationObserver((records) => {
        if (!started || stopped) return
        for (const { target } of records) {
          let card = (target instanceof Element ? target : target.parentElement)?.closest(ANY_FEED_CARD)
          while (card) {
            changed.add(card)
            card = card.parentElement?.closest(ANY_FEED_CARD)
          }
        }
        schedule()
      })
      const target = root.body ?? root.documentElement
      if (target) {
        observer.observe(target, { childList: true, subtree: true, characterData: true })
      }
      flush(true)
    },
    stop() {
      if (!started && !observer) return
      started = false
      stopped = true
      if (timer !== null) clearTimeout(timer)
      timer = null
      observer?.disconnect()
      observer = null
    },
    cardCount() {
      return lastCardCount
    },
  }
}
