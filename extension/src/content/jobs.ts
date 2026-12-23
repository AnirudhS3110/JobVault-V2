/** LinkedIn Jobs section reading, adapted from ScrollCollector (PolyForm Noncommercial 1.0.0). */

import type { Audience } from '../types'
import { readAudience } from './audience'
import { fitText, readText } from './read-text'
import {
  ABOUT_JOB_HEADING,
  JOB_CARD_CONTAINER,
  JOB_CHROME_LINE_RE,
  JOB_DESCRIPTION,
  JOB_LINK,
  JOB_OPENED_COMPANY,
  JOB_OPENED_LOCATION,
  JOB_OPENED_TITLE,
} from './selectors'

/** Which job the last accepted description belongs to. */
export interface JobMemory {
  lastJobId: string | null
  lastDescription: string
}

export function createJobMemory(): JobMemory {
  return { lastJobId: null, lastDescription: '' }
}

export interface JobEntry {
  id: string
  title: string | null
  company: string | null
  location: string | null
  text: string
  cutOff: boolean
  audience: Audience
}

function jobIdFromHref(href: string): string | null {
  const view = /\/jobs\/view\/(\d+)/.exec(href)
  if (view?.[1]) return view[1]
  const current = /[?&]currentJobId=(\d+)/.exec(href)
  return current?.[1] ?? null
}

function jobIdFromUrl(url: URL): string | null {
  const view = /\/jobs\/view\/(\d+)/.exec(url.pathname)
  if (view?.[1]) return view[1]
  const current = url.searchParams.get('currentJobId')
  return current && /^\d+$/.test(current) ? current : null
}

/** The nearest list item, or the link itself when that item holds other jobs too. */
function cardOf(link: Element): Element {
  const item = link.closest(JOB_CARD_CONTAINER)
  if (!item) return link
  const ids = new Set(Array.from(item.querySelectorAll(JOB_LINK)).map((other) => jobIdFromHref(other.getAttribute('href') ?? '')))
  return ids.size > 1 ? link : item
}

function usefulLines(card: Element): string[] {
  const lines = readText(card)
    .split(/\n+/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !JOB_CHROME_LINE_RE.test(line))
  const seen = new Set<string>()
  const kept: string[] = []
  for (const line of lines) {
    const key = line.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    kept.push(line)
  }
  return kept
}

function findAboutJobText(root: Document): string | null {
  const heading = Array.from(root.querySelectorAll(ABOUT_JOB_HEADING)).find(
    (el) => readText(el).toLowerCase() === 'about the job',
  )
  if (heading) {
    let sibling = heading.nextElementSibling
    while (sibling) {
      const text = readText(sibling)
      if (text) return text
      sibling = sibling.nextElementSibling
    }
    let parent = heading.parentElement
    for (let depth = 0; depth < 3 && parent; depth += 1) {
      const next = parent.nextElementSibling
      if (next) {
        const text = readText(next)
        if (text) return text
      }
      parent = parent.parentElement
    }
  }
  const description = root.querySelector(JOB_DESCRIPTION)
  return description ? readText(description) || null : null
}

function openedJobFields(root: Document): { title: string | null; company: string | null; location: string | null } {
  const titleEl = root.querySelector(JOB_OPENED_TITLE)
  const companyEl = root.querySelector(JOB_OPENED_COMPANY)
  const locationEl = root.querySelector(JOB_OPENED_LOCATION)
  return {
    title: titleEl ? readText(titleEl) || null : null,
    company: companyEl ? readText(companyEl) || null : null,
    location: locationEl ? readText(locationEl) || null : null,
  }
}

/** Reads every job card plus, when a job is open, the description under "About the job". */
export function collectJobs(root: Document, url: URL, memory: JobMemory): JobEntry[] {
  const entries = new Map<string, JobEntry>()
  for (const link of Array.from(root.querySelectorAll(JOB_LINK))) {
    const id = jobIdFromHref(link.getAttribute('href') ?? '')
    if (!id || entries.has(id)) continue
    const card = cardOf(link)
    const lines = usefulLines(card)
    if (lines.length < 2) continue
    entries.set(id, {
      id,
      title: lines[0] ?? null,
      company: lines[1] ?? null,
      location: lines[2] ?? null,
      text: '',
      cutOff: false,
      audience: readAudience(card),
    })
  }

  const openedId = jobIdFromUrl(url)
  if (openedId) {
    const description = findAboutJobText(root)
    if (description) {
      const fitted = fitText(description)
      const stale =
        memory.lastJobId !== null &&
        memory.lastJobId !== openedId &&
        memory.lastDescription === fitted.text
      if (!stale) {
        let entry = entries.get(openedId)
        if (!entry) {
          entry = { id: openedId, ...openedJobFields(root), text: '', cutOff: false, audience: 'UNKNOWN' }
          entries.set(openedId, entry)
        }
        entry.text = fitted.text
        entry.cutOff = fitted.cutOff
        memory.lastDescription = fitted.text
        memory.lastJobId = openedId
      }
    }
  }
  return [...entries.values()]
}
