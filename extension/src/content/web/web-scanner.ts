/**
 * Scanner for every website except LinkedIn. One MutationObserver; reads at start and at most
 * every 500 ms after changes. Adapted from the LinkedIn scanner's observer and growth re-check
 * (PolyForm Noncommercial 1.0.0).
 */

import { emptyStats, type CollectedPost, type LinkSource } from '../../types'
import type { Scanner, ScannerOptions } from '../scanner'
import { fitText } from '../read-text'
import { readCareerPage } from './career-page'
import { hashText } from './hash'
import { readJobPage } from './job-page'
import { createJobListCache, readJobList, type JobListCache } from './job-list'
import { findWebPosts, readWebPostContent, type WebPostContext } from './posts'

const FLUSH_GAP_MS = 500
const CAREER_QUIET_MS = 1500
const GROWTH_MIN = 20
const MAX_GREW = 20

interface Incoming {
  key: string
  kind: 'JOB' | 'POST' | 'PAGE'
  url: string | null
  linkSource: LinkSource
  text: string
  cutOffForced: boolean
  author: string | null
  title: string | null
  company: string | null
  location: string | null
  fromJobPage: boolean
  countsHiring: boolean
}

export function createWebScanner(options: ScannerOptions): Scanner {
  const { root, onPosts } = options
  const stats = emptyStats()
  const emitted = new Map<string, CollectedPost>()
  const jobPageKeys = new Set<string>()
  const nonHiringPosts = new Set<string>()
  let listCache: JobListCache = createJobListCache()
  let observer: MutationObserver | null = null
  let timer: ReturnType<typeof setTimeout> | null = null
  let quietTimer: ReturnType<typeof setTimeout> | null = null
  let started = false
  let stopped = false
  let lastFlush = 0
  let lastUrl = ''
  let lastCardCount = 0
  let lastNormalCardCount = 0
  let reported = ''
  let otherFound = false
  let careerRecognized = false

  const recordGrew = (before: number, after: number) => {
    if (before === 0) return
    if (stats.grew.length >= MAX_GREW) stats.grew.shift()
    stats.grew.push({ before, after })
  }

  const recordNewPost = (post: CollectedPost, countsHiring: boolean) => {
    stats.seen += 1
    if (post.kind === 'JOB') stats.jobs += 1
    if (countsHiring) stats.hiring += 1
    stats.links[post.linkSource] += 1
    stats.audience[post.audience] += 1
    if (post.cutOff) stats.cutOff += 1
  }

  const processIncoming = (
    incoming: Incoming,
    out: CollectedPost[],
    outIndex: Map<string, number>,
    now: number,
  ) => {
    const fitted = fitText(incoming.text)
    const cutOff = incoming.cutOffForced ? true : fitted.cutOff
    const existing = emitted.get(incoming.key)
    if (!existing) {
      const post: CollectedPost = {
        key: incoming.key,
        kind: incoming.kind,
        url: incoming.url,
        linkSource: incoming.linkSource,
        text: fitted.text,
        cutOff,
        author: incoming.author,
        title: incoming.title,
        company: incoming.company,
        location: incoming.location,
        audience: 'UNKNOWN',
        collectedAt: now,
      }
      emitted.set(incoming.key, post)
      if (incoming.fromJobPage) jobPageKeys.add(incoming.key)
      recordNewPost(post, incoming.countsHiring)
      outIndex.set(incoming.key, out.length)
      out.push(post)
      return
    }

    const existingFromJobPage = incoming.kind === 'JOB' && jobPageKeys.has(incoming.key)
    if (incoming.fromJobPage) jobPageKeys.add(incoming.key)
    const cardOverJobPage = incoming.kind === 'JOB' && !incoming.fromJobPage && existingFromJobPage
    const textAllowed = !cardOverJobPage
    const textGrew =
      textAllowed && fitted.text.length > existing.text.length + GROWTH_MIN
    const author = incoming.author ?? existing.author
    const title = incoming.title ?? existing.title
    const company = incoming.company ?? existing.company
    const location = incoming.location ?? existing.location
    const fieldsBecameKnown =
      (existing.title === null && title !== null) ||
      (existing.company === null && company !== null) ||
      (existing.location === null && location !== null)
    if (!textGrew && !fieldsBecameKnown) return

    let text = existing.text
    let nextCutOff = existing.cutOff
    if (textAllowed && (textGrew || fitted.text.length > existing.text.length)) {
      text = fitted.text
      nextCutOff = cutOff
    }
    let linkSource = existing.linkSource
    if (incoming.fromJobPage) linkSource = incoming.linkSource
    else if (existing.linkSource === 'none' && incoming.linkSource === 'element') {
      linkSource = 'element'
    }
    const updated: CollectedPost = {
      ...existing,
      text,
      cutOff: nextCutOff,
      linkSource,
      author,
      title,
      company,
      location,
      audience: existing.audience,
    }
    if (textGrew) recordGrew(existing.text.length, updated.text.length)
    emitted.set(incoming.key, updated)
    const index = outIndex.get(incoming.key)
    if (index !== undefined) {
      out[index] = updated
    } else {
      outIndex.set(incoming.key, out.length)
      out.push(updated)
    }
  }

  const jobPageIncoming = (draft: NonNullable<ReturnType<typeof readJobPage>>): Incoming => ({
    key: `page:${draft.address}`,
    kind: 'JOB',
    url: draft.address,
    linkSource: 'address',
    text: draft.text,
    cutOffForced: false,
    author: null,
    title: draft.title,
    company: draft.company,
    location: draft.location,
    fromJobPage: true,
    countsHiring: false,
  })

  const careerIncoming = (draft: NonNullable<ReturnType<typeof readCareerPage>>): Incoming => ({
    key: `page:${draft.address}`,
    kind: 'PAGE',
    url: draft.address,
    linkSource: 'address',
    text: draft.text,
    cutOffForced: false,
    author: null,
    title: null,
    company: null,
    location: null,
    fromJobPage: false,
    countsHiring: true,
  })

  const checkCareerPage = () => {
    if (!started || stopped) return
    const win = root.defaultView ?? window
    const href = win.location.href
    if (href !== lastUrl) {
      flush(false)
      return
    }
    if (otherFound) return
    let url: URL
    try {
      url = new URL(href)
    } catch {
      return
    }
    const draft = readCareerPage(root, url)
    const out: CollectedPost[] = []
    const outIndex = new Map<string, number>()
    const now = Date.now()
    if (draft) {
      careerRecognized = true
      processIncoming(careerIncoming(draft), out, outIndex, now)
    } else {
      careerRecognized = false
    }
    lastCardCount = lastNormalCardCount + (careerRecognized ? 1 : 0)
    const numbers = `${lastCardCount}|${stats.seen}`
    if (out.length > 0 || numbers !== reported) onPosts(out, stats)
    reported = numbers
  }

  const scheduleQuiet = () => {
    if (!started || stopped) return
    if (quietTimer !== null) clearTimeout(quietTimer)
    quietTimer = setTimeout(() => {
      quietTimer = null
      checkCareerPage()
    }, CAREER_QUIET_MS)
  }

  const resetPageState = () => {
    otherFound = false
    careerRecognized = false
    lastNormalCardCount = 0
    listCache = createJobListCache()
    scheduleQuiet()
  }

  const flush = (initial: boolean) => {
    if (stopped) return
    lastFlush = Date.now()
    const win = root.defaultView ?? window
    const href = win.location.href
    let urlChanged = false
    if (href !== lastUrl) {
      if (lastUrl !== '') {
        resetPageState()
        urlChanged = true
      }
      lastUrl = href
    }
    let url: URL
    try {
      url = new URL(href)
    } catch {
      return
    }
    const now = Date.now()
    const out: CollectedPost[] = []
    const outIndex = new Map<string, number>()
    const recognizedJobs = new Set<string>()
    let recognizedPosts = 0

    const jobPage = readJobPage(root, url)
    if (jobPage) {
      otherFound = true
      recognizedJobs.add(jobPage.address)
      processIncoming(jobPageIncoming(jobPage), out, outIndex, now)
    }

    for (const entry of readJobList(root, url, listCache)) {
      otherFound = true
      recognizedJobs.add(entry.address)
      processIncoming(
        {
          key: `page:${entry.address}`,
          kind: 'JOB',
          url: entry.address,
          linkSource: 'element',
          text: entry.text,
          cutOffForced: true,
          author: null,
          title: entry.title,
          company: entry.company,
          location: entry.location,
          fromJobPage: false,
          countsHiring: false,
        },
        out,
        outIndex,
        now,
      )
    }

    if (!jobPage) {
      const postElements = findWebPosts(root)
      const context: WebPostContext = { root, total: postElements.length, url }
      for (const element of postElements) {
        const content = readWebPostContent(element, context)
        if (!content) continue
        recognizedPosts += 1
        if (!content.hiring) {
          const id = hashText(content.text)
          if (!nonHiringPosts.has(id)) {
            stats.seen += 1
            nonHiringPosts.add(id)
          }
          continue
        }
        otherFound = true
        const key = content.url ? `page:${content.url}` : `text:${hashText(content.text)}`
        processIncoming(
          {
            key,
            kind: 'POST',
            url: content.url,
            linkSource: content.linkSource,
            text: content.text,
            cutOffForced: false,
            author: content.author,
            title: null,
            company: null,
            location: null,
            fromJobPage: false,
            countsHiring: true,
          },
          out,
          outIndex,
          now,
        )
      }
    }

    if (otherFound && careerRecognized) careerRecognized = false
    lastNormalCardCount = recognizedJobs.size + recognizedPosts
    lastCardCount = lastNormalCardCount + (careerRecognized ? 1 : 0)
    const numbers = `${lastCardCount}|${stats.seen}`
    if (initial || urlChanged || out.length > 0 || numbers !== reported) onPosts(out, stats)
    reported = numbers
  }

  const schedule = () => {
    if (timer !== null || !started || stopped) return
    const delay = lastFlush + FLUSH_GAP_MS - Date.now()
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
      observer = new MutationObserver(() => {
        if (!started || stopped) return
        scheduleQuiet()
        schedule()
      })
      const target = root.body ?? root.documentElement
      if (target) {
        observer.observe(target, { childList: true, subtree: true, characterData: true })
      }
      flush(true)
      scheduleQuiet()
    },
    stop() {
      if (!started && !observer) return
      started = false
      stopped = true
      if (timer !== null) clearTimeout(timer)
      timer = null
      if (quietTimer !== null) clearTimeout(quietTimer)
      quietTimer = null
      observer?.disconnect()
      observer = null
    },
    cardCount() {
      return lastCardCount
    },
  }
}
