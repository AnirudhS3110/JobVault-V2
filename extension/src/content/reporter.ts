/** Hands scan reports to the background, and sends posts again when a report did not arrive. */

import type { ContentMessage } from '../messages'
import type { CollectedPost, ScanStats } from '../types'

export interface ReporterOptions {
  send: (message: ContentMessage) => Promise<unknown>
  /** Scanning was turned off without this tab hearing of it. */
  onStop: () => void
}

export interface Reporter {
  report(posts: CollectedPost[], stats: ScanStats, cardCount: number): void
  stop(): void
}

const RETRY_MS = 1_000
const MAX_RETRIES = 5
/** The background refuses a report with more posts than this. */
const MAX_POSTS_PER_REPORT = 300

export function createReporter({ send, onStop }: ReporterOptions): Reporter {
  const undelivered = new Map<string, CollectedPost>()
  let latest: { stats: ScanStats; cardCount: number } | null = null
  let timer: ReturnType<typeof setTimeout> | null = null
  let retries = 0
  let stopped = false
  let warned = false

  const failed = (posts: CollectedPost[], error: unknown) => {
    if (stopped) return
    for (const post of posts) {
      // A newer copy of the same post may be waiting already.
      if (!undelivered.has(post.key)) undelivered.set(post.key, post)
    }
    if (timer !== null || undelivered.size === 0) return
    if (retries >= MAX_RETRIES) {
      // One failure is normal: the browser stops and starts the background as it likes.
      if (!warned) console.warn('[JobVault] Scan reports do not arrive. They are sent again with the next one.', error)
      warned = true
      return
    }
    retries += 1
    timer = setTimeout(() => {
      timer = null
      deliver()
    }, RETRY_MS * retries)
  }

  const deliver = () => {
    if (stopped || !latest) return
    const posts = [...undelivered.values()].slice(0, MAX_POSTS_PER_REPORT)
    for (const post of posts) undelivered.delete(post.key)
    send({ type: 'REPORT_POSTS', posts, ...latest }).then(
      (answer) => {
        if (typeof answer === 'object' && answer !== null && 'stop' in answer) {
          onStop()
          return
        }
        if (typeof answer === 'object' && answer !== null && 'ok' in answer && answer.ok === false) {
          failed(posts, 'refused')
          return
        }
        retries = 0
        warned = false
      },
      (error: unknown) => failed(posts, error),
    )
  }

  return {
    report(posts, stats, cardCount) {
      for (const post of posts) undelivered.set(post.key, post)
      latest = { stats, cardCount }
      deliver()
    },
    stop() {
      stopped = true
      if (timer !== null) clearTimeout(timer)
      timer = null
    },
  }
}
