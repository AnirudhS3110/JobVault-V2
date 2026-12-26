/** Reading one job's own page, from JSON-LD JobPosting data or from its address and text. */

import { readText } from '../read-text'
import { cleanAddress, jobAddressMatch } from './addresses'
import { findJobCardRegions, ROLE_RE } from './job-list'
import { cloneMainContent, readMainText } from './page-text'

const JOB_WORD_RE = /\b(?:responsibilit(?:y|ies)|requirements?|qualifications?|apply|experience)\b/i
const CLEARLY_MORE_RATIO = 1.25
const CLEARLY_MORE_DIFF = 30

type JsonObject = Record<string, unknown>

export interface JobPageDraft {
  address: string
  title: string
  company: string | null
  location: string | null
  text: string
}

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function normalize(value: string): string {
  return value.replace(/\s+/g, ' ').trim()
}

function textOf(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const text = normalize(value)
  return text || null
}

function lastTypeSegment(type: string): string {
  const parts = type.split(/[/#:]/)
  return parts[parts.length - 1] ?? type
}

function isJobPosting(value: JsonObject): boolean {
  const type = value['@type']
  if (typeof type === 'string') return lastTypeSegment(type).toLowerCase() === 'jobposting'
  if (Array.isArray(type)) {
    return type.some(
      (item) => typeof item === 'string' && lastTypeSegment(item).toLowerCase() === 'jobposting',
    )
  }
  return false
}

function collectPostings(value: unknown, out: JsonObject[], seen: Set<JsonObject>): void {
  if (Array.isArray(value)) {
    for (const item of value) collectPostings(item, out, seen)
    return
  }
  if (!isObject(value) || seen.has(value)) return
  seen.add(value)
  if (isJobPosting(value)) {
    out.push(value)
    return
  }
  for (const key of Object.keys(value)) collectPostings(value[key], out, seen)
}

function organizationName(value: unknown): string | null {
  if (Array.isArray(value)) {
    for (const item of value) {
      const name = organizationName(item)
      if (name) return name
    }
    return null
  }
  if (typeof value === 'string') return normalize(value) || null
  if (!isObject(value)) return null
  return textOf(value.name)
}

function postingKey(job: JsonObject): string {
  return [
    textOf(job.title) ?? '',
    organizationName(job.hiringOrganization) ?? '',
    typeof job.description === 'string' ? job.description : '',
  ].join('|')
}

function readPostings(root: Document): JsonObject[] {
  const found: JsonObject[] = []
  const seen = new Set<JsonObject>()
  for (const script of Array.from(root.querySelectorAll('script[type="application/ld+json"]'))) {
    const raw = script.textContent?.trim()
    if (!raw) continue
    let data: unknown
    try {
      data = JSON.parse(raw)
    } catch {
      continue
    }
    collectPostings(data, found, seen)
  }
  const unique: JsonObject[] = []
  const keys = new Set<string>()
  for (const job of found) {
    const key = postingKey(job)
    if (keys.has(key)) continue
    keys.add(key)
    unique.push(job)
  }
  return unique
}

function readH1s(root: Document): string[] {
  return Array.from(root.querySelectorAll('h1'))
    .map((heading) => normalize(readText(heading)))
    .filter((text) => text.length > 0)
}

function choosePosting(postings: JsonObject[], h1s: string[], documentTitle: string): JsonObject | null {
  if (postings.length === 0) return null
  if (postings.length === 1) return postings[0] ?? null
  const titled = postings
    .map((posting) => ({ posting, title: (textOf(posting.title) ?? '').toLowerCase() }))
    .filter((entry) => entry.title.length > 0)
  const lowerH1s = h1s.map((heading) => heading.toLowerCase())

  const exactH1 = titled.filter((entry) => lowerH1s.includes(entry.title))
  if (exactH1.length === 1) return exactH1[0]?.posting ?? null
  if (exactH1.length > 1) return null

  const lowerDocumentTitle = documentTitle.toLowerCase()
  const exactDocument = titled.filter(
    (entry) => lowerDocumentTitle.length > 0 && entry.title === lowerDocumentTitle,
  )
  if (exactDocument.length === 1) return exactDocument[0]?.posting ?? null
  if (exactDocument.length > 1) return null

  const contained = titled.filter(
    (entry) =>
      lowerH1s.some((heading) => heading.includes(entry.title)) ||
      (lowerDocumentTitle.length > 0 && lowerDocumentTitle.includes(entry.title)),
  )
  if (contained.length === 1) return contained[0]?.posting ?? null
  if (contained.length > 1) {
    const sorted = [...contained].sort((a, b) => b.title.length - a.title.length)
    const first = sorted[0]
    const second = sorted[1]
    if (first && second && first.title.length > second.title.length) return first.posting
  }
  return null
}

function ogSiteName(root: Document): string | null {
  const meta = root.querySelector('meta[property="og:site_name"]')
  if (!meta) return null
  return textOf(meta.getAttribute('content'))
}

function addressPart(value: unknown): string | null {
  if (typeof value === 'string') return normalize(value) || null
  if (!isObject(value)) return null
  return textOf(value.name)
}

function formatPlace(value: unknown): string | null {
  if (typeof value === 'string') return normalize(value) || null
  if (!isObject(value)) return null
  const parts: string[] = []
  const address = value.address
  if (typeof address === 'string') {
    const text = normalize(address)
    if (text) parts.push(text)
  } else {
    const placeAddress = isObject(address) ? address : value
    for (const key of ['addressLocality', 'addressRegion', 'addressCountry']) {
      const part = addressPart(placeAddress[key])
      if (part && !parts.includes(part)) parts.push(part)
    }
    if (parts.length === 0) {
      const street = addressPart(placeAddress.streetAddress)
      if (street) parts.push(street)
    }
  }
  if (parts.length === 0) {
    const name = addressPart(value.name)
    if (name) parts.push(name)
  }
  return parts.length > 0 ? parts.join(', ') : null
}

function hasTelecommute(value: unknown): boolean {
  if (typeof value === 'string') return /telecommute/i.test(value)
  if (Array.isArray(value)) return value.some((item) => hasTelecommute(item))
  return false
}

function locationFrom(job: JsonObject): string | null {
  if (hasTelecommute(job.jobLocationType)) return 'Remote'
  const raw = job.jobLocation
  const places = Array.isArray(raw) ? raw : raw === undefined ? [] : [raw]
  const found: string[] = []
  for (const place of places) {
    const text = formatPlace(place)
    if (text && !found.includes(text)) found.push(text)
  }
  return found.length > 0 ? found.join('; ') : null
}

function descriptionText(job: JsonObject): string {
  const value = job.description
  if (typeof value !== 'string' || value.trim().length === 0) return ''
  const parsed = new DOMParser().parseFromString(value, 'text/html')
  return readText(parsed.body)
}

function appendDescription(mainText: string, description: string): string {
  if (!description) return mainText
  if (!mainText) return description
  if (description.length <= mainText.length * CLEARLY_MORE_RATIO) return mainText
  if (description.length - mainText.length <= CLEARLY_MORE_DIFF) return mainText
  return `${mainText}\n\n${description}`
}

function readJobPostingPage(
  root: Document,
  url: URL,
  job: JsonObject,
  h1s: string[],
): JobPageDraft | null {
  const address = jobAddressMatch(url.href, url.href)?.address ?? cleanAddress(url.href, url.href)
  if (!address) return null
  const title = textOf(job.title) ?? h1s[0] ?? null
  if (!title) return null
  const mainText = readMainText(root)
  const text = appendDescription(mainText, descriptionText(job))
  return {
    address,
    title,
    company: organizationName(job.hiringOrganization) ?? ogSiteName(root),
    location: locationFrom(job),
    text,
  }
}

export function readJobPage(root: Document, url: URL): JobPageDraft | null {
  const h1s = readH1s(root)
  const postings = readPostings(root)
  if (postings.length > 0) {
    const job = choosePosting(postings, h1s, normalize(root.title ?? ''))
    if (!job) return null
    return readJobPostingPage(root, url, job, h1s)
  }

  const match = jobAddressMatch(url.href, url.href)
  if (!match) return null
  const { address } = match
  const title = h1s[0]
  if (!title || (match.weak && !ROLE_RE.test(title))) return null
  const mainText = readMainText(root)
  const regions = findJobCardRegions(root, url)
  let ownText = mainText
  if (regions.length >= 3) {
    const clone = cloneMainContent(root)
    if (clone) {
      for (const region of findJobCardRegions(clone, url)) {
        if (region.card !== clone) region.card.remove()
      }
      ownText = readText(clone)
    }
  }
  if (!JOB_WORD_RE.test(ownText)) return null
  return {
    address,
    title,
    company: ogSiteName(root),
    location: null,
    text: mainText,
  }
}
