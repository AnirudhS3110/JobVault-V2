/** Reading job links and their cards from a list or career page, adapted from ScrollCollector's card-bounds idea (PolyForm Noncommercial 1.0.0). */

import { readText } from '../read-text'
import { cleanAddress, jobAddress, jobAddressMatch, type JobAddressMatch } from './addresses'

const MAX_CARD_CHARS = 1500
const MAX_FIELD_CHARS = 120
const CARD_STOP_TAGS = new Set(['BODY', 'MAIN', 'UL', 'OL', 'TABLE'])
const NAV_SELECTOR = 'nav, footer, [role="navigation"], [role="contentinfo"]'
const HEADING_TAGS = new Set(['H1', 'H2', 'H3', 'H4', 'H5', 'H6'])
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const REJECT_TITLE_RE =
  /^(?:save|share|details|new|featured|urgent|promoted|actively hiring|(?:apply|read|learn|know|see|view|show|find)(?: (?:now|here|more|job|jobs|details|role|position|opening|out|online|for|this|the|job details|full|description))*)$/
const PURE_NUMBER_RE = /^[\d\s.,:;+()/#-]+$/

/** A person's role, not a department: "Product Designer", but not "Sales" or "Our engineers". */
export const ROLE_RE =
  /\b(?:engineer|developer|programmer|sde|sdet|tester|analyst|scientist|architect|administrator|designer|consultant|associate|specialist|executive|manager|lead|officer|recruiter|accountant|writer|technician|trainee|apprentice|intern(?:ship)?|fresher|devops|qa|director|coordinator|supervisor|representative|assistant|editor|producer|counsel|attorney|lawyer|paralegal|pharmacist|nurse|doctor|teacher|driver|chef|clerk|operator|planner|buyer|merchandiser|cashier|receptionist|photographer|animator|illustrator|translator|economist|statistician|strategist|advisor|adviser|agent|broker|banker|head|president)\b/i

/** "Product Manager Jobs" is a list, and "How to find recruiters" an article. */
const NOT_A_JOB_TITLE_RE = /\bjobs(?:$| in\b)|^\W*(?:how|why|what|when|where|top|best|\d+)\b/i

const COMPANY_TOKENS = new Set(['company', 'companies', 'comp', 'compname', 'employer', 'organization', 'org'])
const LOCATION_TOKENS = new Set(['location', 'locations', 'loc', 'address', 'city', 'place'])

export interface JobListEntry {
  address: string
  title: string
  text: string
  company: string | null
  location: string | null
}

export interface JobCardRef {
  address: string
  link: Element
  card: Element
  title: string
  text: string
  company: string | null
  location: string | null
  slugOnly: boolean
}

export interface JobLinkRegion {
  address: string
  link: Element
  card: Element
  slugOnly: boolean
}

interface CachedCard {
  base: string
  href: string
  anchor: Element
  length: number
  title: string
  text: string
  company: string | null
  location: string | null
}

export interface JobListCache {
  links: WeakMap<Element, { href: string; base: string; match: JobAddressMatch | null }>
  cards: WeakMap<Element, CachedCard>
}

export function createJobListCache(): JobListCache {
  return { links: new WeakMap(), cards: new WeakMap() }
}

const MULTI = Symbol('multiple')
type Summary = string | typeof MULTI | null

interface LinkCandidate {
  anchor: Element
  match: JobAddressMatch
}

interface LinkAnalysis {
  groups: Map<string, LinkCandidate[]>
  summaries: WeakMap<Element, Summary>
  shapeCounts: Map<string, Set<string>>
}

function normalizeText(value: string): string {
  return value.replace(/\s+/g, ' ').trim()
}

function isDocument(root: Document | Element): root is Document {
  return root.nodeType === 9
}

function anchorsIn(root: Document | Element): Element[] {
  const anchors = Array.from(root.querySelectorAll('a[href]'))
  if (!isDocument(root) && root.matches('a[href]')) anchors.unshift(root)
  return anchors
}

function elementsIn(root: Document | Element): Element[] {
  const elements = Array.from(root.querySelectorAll('*'))
  if (!isDocument(root)) elements.unshift(root)
  return elements
}

function matchLink(anchor: Element, url: URL, cache?: JobListCache): JobAddressMatch | null {
  const href = anchor.getAttribute('href') ?? ''
  if (!href) return null
  if (!cache) return jobAddressMatch(href, url.href)
  const cached = cache.links.get(anchor)
  if (cached && cached.href === href && cached.base === url.href) return cached.match
  const match = jobAddressMatch(href, url.href)
  cache.links.set(anchor, { href, base: url.href, match })
  return match
}

function shapeOf(address: string): string {
  try {
    const url = new URL(address)
    const parts = url.pathname
      .split('/')
      .filter((part) => part.length > 0)
      .map((part) => {
        if (UUID_RE.test(part)) return ':uuid'
        if (/\d{3,}/.test(part)) return ':id'
        const hyphens = part.match(/-/g)?.length ?? 0
        if (hyphens >= 2) return `:slug${hyphens}`
        return part.toLowerCase()
      })
    return `${url.origin}/${parts.join('/')}`
  } catch {
    return address
  }
}

function analyzeLinks(root: Document | Element, url: URL, cache?: JobListCache): LinkAnalysis {
  const currentAddresses = new Set<string>()
  const currentJob = jobAddress(url.href)
  if (currentJob) currentAddresses.add(currentJob)
  const currentClean = cleanAddress(url.href)
  if (currentClean) currentAddresses.add(currentClean)

  const anchors = anchorsIn(root)
  const matches = new WeakMap<Element, JobAddressMatch>()
  for (const anchor of anchors) {
    const match = matchLink(anchor, url, cache)
    if (match) matches.set(anchor, match)
  }

  const summaries = new WeakMap<Element, Summary>()
  const elements = elementsIn(root)
  for (let index = elements.length - 1; index >= 0; index -= 1) {
    const element = elements[index]
    if (!element) continue
    const own = matches.get(element)
    let summary: Summary = own ? own.address : null
    const children = element.children
    for (let childIndex = 0; childIndex < children.length; childIndex += 1) {
      const child = children[childIndex]
      if (!child) continue
      const childSummary = summaries.get(child)
      if (childSummary === null || childSummary === undefined) continue
      if (childSummary === MULTI) {
        summary = MULTI
        break
      }
      if (summary === null) {
        summary = childSummary
      } else if (summary !== childSummary) {
        summary = MULTI
        break
      }
    }
    summaries.set(element, summary)
  }

  const groups = new Map<string, LinkCandidate[]>()
  const shapeCounts = new Map<string, Set<string>>()
  for (const anchor of anchors) {
    const match = matches.get(anchor)
    if (!match) continue
    if (anchor.closest(NAV_SELECTOR)) continue
    if (currentAddresses.has(match.address)) continue
    const candidate: LinkCandidate = { anchor, match }
    const group = groups.get(match.address)
    if (group) group.push(candidate)
    else groups.set(match.address, [candidate])
    if (match.slugOnly) {
      const shape = shapeOf(match.address)
      let addresses = shapeCounts.get(shape)
      if (!addresses) {
        addresses = new Set()
        shapeCounts.set(shape, addresses)
      }
      addresses.add(match.address)
    }
  }
  return { groups, summaries, shapeCounts }
}

function cardOf(
  anchor: Element,
  address: string,
  summaries: WeakMap<Element, Summary>,
  root: Document | Element,
): Element {
  let card = anchor
  let node = anchor.parentElement
  while (node) {
    const tag = node.tagName.toUpperCase()
    if (CARD_STOP_TAGS.has(tag)) break
    const summary = summaries.get(node)
    if (summary === MULTI) break
    if (typeof summary === 'string' && summary !== address) break
    if ((node.textContent?.length ?? 0) > MAX_CARD_CHARS) break
    card = node
    if (!isDocument(root) && node === root) break
    node = node.parentElement
  }
  return card
}

function isAcceptableTitle(value: string): boolean {
  const title = normalizeText(value)
  if (title.length < 3 || title.length > 150) return false
  if (PURE_NUMBER_RE.test(title)) return false
  const key = title
    .toLowerCase()
    .replace(/[\s.…→›»>-]+$/u, '')
    .trim()
  return !REJECT_TITLE_RE.test(key)
}

function isHeading(element: Element): boolean {
  return HEADING_TAGS.has(element.tagName) || element.getAttribute('role') === 'heading'
}

function findTitle(card: Element, link: Element, descendants: Element[]): string | null {
  const tryTitle = (value: string): string | null => {
    if (!isAcceptableTitle(value)) return null
    // A badge glued to the title: "Automation Engineer, ITNew".
    return normalizeText(value).replace(/(?<=\S)New$/, '')
  }
  if (isHeading(card)) {
    const own = tryTitle(readText(card))
    if (own) return own
  }
  const headings = descendants.filter(isHeading)
  // The link's own heading, then its text: another heading may be the section's ("Similar jobs").
  for (const element of headings) {
    if (!element.contains(link) && !link.contains(element)) continue
    const heading = tryTitle(readText(element))
    if (heading) return heading
  }
  // A link around a whole row has the title on its first line and the place below it.
  const linkLines = readText(link).split('\n')
  const linkText = linkLines.map(tryTitle).find((line) => line !== null)
  if (linkText) return linkText
  for (const element of headings) {
    const heading = tryTitle(readText(element))
    if (heading) return heading
  }
  const aria = link.getAttribute('aria-label')
  if (aria) {
    const fromAria = tryTitle(aria)
    if (fromAria) return fromAria
  }
  const titleAttribute = link.getAttribute('title')
  if (titleAttribute) {
    const fromAttribute = tryTitle(titleAttribute)
    if (fromAttribute) return fromAttribute
  }
  return null
}

function splitTokens(value: string): string[] {
  return value
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 0)
}

function fieldMarkers(element: Element): { company: boolean; location: boolean } {
  const tokens: string[] = []
  const className = element.getAttribute('class')
  if (className) tokens.push(...splitTokens(className))
  const id = element.getAttribute('id')
  if (id) tokens.push(...splitTokens(id))
  const attributes = element.attributes
  for (let index = 0; index < attributes.length; index += 1) {
    const attribute = attributes[index]
    if (!attribute) continue
    if (attribute.name === 'itemprop') {
      tokens.push(...splitTokens(attribute.value))
      continue
    }
    if (!attribute.name.startsWith('data-')) continue
    tokens.push(...splitTokens(attribute.name))
    tokens.push(...splitTokens(attribute.value))
  }
  return {
    company: tokens.some((token) => COMPANY_TOKENS.has(token)),
    location: tokens.some((token) => LOCATION_TOKENS.has(token)),
  }
}

function fieldText(element: Element, anchor: Element, title: string): string | null {
  if (element === anchor || element.contains(anchor)) return null
  const raw = readText(element)
  if (!raw) return null
  const text = raw
    .split(/\n+/)
    .map((line) => line.trim())
    // A label above the value: "locations", then "India Remote".
    .filter((line) => line.length > 0 && !/^(?:company|employer|locations?|address):?$/i.test(line))
    .join(', ')
    .replace(/\s+/g, ' ')
    .trim()
  if (text.length === 0 || text.length > MAX_FIELD_CHARS) return null
  if (text.toLowerCase() === title.toLowerCase()) return null
  return text
}

function strongItemprop(element: Element, field: 'company' | 'location'): boolean {
  const ip = (element.getAttribute('itemprop') ?? '').toLowerCase()
  if (field === 'company') {
    return ip.includes('hiringorganization') || ip === 'organization' || ip === 'employer' || ip === 'company'
  }
  return ip.includes('joblocation') || ip === 'address'
}

function firstInnermost(valid: { element: Element; text: string }[]): string | null {
  for (const candidate of valid) {
    const containsOther = valid.some(
      (other) => other.element !== candidate.element && candidate.element.contains(other.element),
    )
    if (!containsOther) return candidate.text
  }
  return null
}

function readFields(
  descendants: Element[],
  anchor: Element,
  title: string,
): { company: string | null; location: string | null } {
  let company: string | null = null
  let location: string | null = null
  for (const element of descendants) {
    if (!element.hasAttribute('itemprop')) continue
    if (company === null && strongItemprop(element, 'company')) {
      company = fieldText(element, anchor, title)
    }
    if (location === null && strongItemprop(element, 'location')) {
      location = fieldText(element, anchor, title)
    }
    if (company !== null && location !== null) return { company, location }
  }
  const companyCandidates: { element: Element; text: string }[] = []
  const locationCandidates: { element: Element; text: string }[] = []
  for (const element of descendants) {
    const flags = fieldMarkers(element)
    if (company === null && flags.company) {
      const text = fieldText(element, anchor, title)
      if (text) companyCandidates.push({ element, text })
    }
    if (location === null && flags.location) {
      const text = fieldText(element, anchor, title)
      if (text) locationCandidates.push({ element, text })
    }
  }
  return {
    company: company ?? firstInnermost(companyCandidates),
    location: location ?? firstInnermost(locationCandidates),
  }
}

interface CardReading {
  title: string
  text: string
  company: string | null
  location: string | null
}

function readCard(card: Element, anchor: Element): CardReading | null {
  const descendants = Array.from(card.querySelectorAll('*'))
  const title = findTitle(card, anchor, descendants)
  if (!title) return null
  const fields = readFields(descendants, anchor, title)
  return {
    title,
    text: readText(card),
    company: fields.company,
    location: fields.location,
  }
}

/** Job links and their card bounds without title checks (for telling a list from a job page). */
export function findJobCardRegions(
  root: Document | Element,
  url: URL,
  cache?: JobListCache,
): JobLinkRegion[] {
  const analysis = analyzeLinks(root, url, cache)
  const regions: JobLinkRegion[] = []
  for (const [address, candidates] of analysis.groups) {
    const candidate = candidates[0]
    if (!candidate) continue
    regions.push({
      address,
      link: candidate.anchor,
      card: cardOf(candidate.anchor, address, analysis.summaries, root),
      slugOnly: candidate.match.slugOnly,
    })
  }
  return regions
}

export function findJobCards(root: Document | Element, url: URL, cache?: JobListCache): JobCardRef[] {
  const analysis = analyzeLinks(root, url, cache)
  const refs: JobCardRef[] = []
  for (const [address, candidates] of analysis.groups) {
    for (const candidate of candidates) {
      const card = cardOf(candidate.anchor, address, analysis.summaries, root)
      const href = candidate.anchor.getAttribute('href') ?? ''
      const length = card.textContent?.length ?? 0
      const cached = cache?.cards.get(card)
      let reading: CardReading | null
      if (
        cached &&
        cached.base === url.href &&
        cached.href === href &&
        cached.anchor === candidate.anchor &&
        cached.length === length
      ) {
        reading = {
          title: cached.title,
          text: cached.text,
          company: cached.company,
          location: cached.location,
        }
      } else {
        reading = readCard(card, candidate.anchor)
        if (reading && cache) {
          cache.cards.set(card, {
            base: url.href,
            href,
            anchor: candidate.anchor,
            length,
            ...reading,
          })
        }
      }
      if (!reading) continue
      if (candidate.match.slugOnly) {
        if (candidate.match.weak && !ROLE_RE.test(reading.title)) continue
        if (NOT_A_JOB_TITLE_RE.test(reading.title)) continue
        const hasRole = ROLE_RE.test(reading.title)
        const siblings = analysis.shapeCounts.get(shapeOf(address))?.size ?? 0
        if (!hasRole && siblings < 2) continue
      }
      refs.push({
        address,
        link: candidate.anchor,
        card,
        title: reading.title,
        text: reading.text,
        company: reading.company,
        location: reading.location,
        slugOnly: candidate.match.slugOnly,
      })
      break
    }
  }
  return refs
}

export function readJobList(root: Document | Element, url: URL, cache?: JobListCache): JobListEntry[] {
  return findJobCards(root, url, cache).map((ref) => ({
    address: ref.address,
    title: ref.title,
    text: ref.text,
    company: ref.company,
    location: ref.location,
  }))
}
