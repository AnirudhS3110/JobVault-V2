/** Finding and reading posts on X, Reddit, Facebook and ordinary article pages, adapted from ScrollCollector (PolyForm Noncommercial 1.0.0). */

import { readText } from '../read-text'
import { isHiringPost } from '../hiring'
import { cleanAddress, jobAddress } from './addresses'

const X_SELECTOR = 'article[data-testid="tweet"]'
const REDDIT_SELECTOR = 'shreddit-post'
const ARTICLE_SELECTOR = 'article, [role="article"]'
const HEADING_SELECTOR = 'h1, h2, h3, h4, h5, h6, [role="heading"]'
const AUTHOR_SELECTOR = '[rel="author"], [itemprop="author"], [data-testid="author"], [data-testid="post-author"]'

const POST_URL_RE =
  /\/status(?:es)?\/\d|\/comments\/|\/posts?\/|\/feed\/update\/|\/permalink|story_fbid=|\/p\/[^/]+|\/articles?\/|\/pulse\/|\/item\?id=|\/issues\/\d|\/pull\/\d|\/discussions\/\d|\/watch|\/shorts\/|\/videos?\/|\/reels?\/|\/blog\/[^/]+|\/\d{4}\/\d{1,2}\//i

const REJECTED_FIRST_SEGMENTS = new Set([
  'search',
  'hashtag',
  'hashtags',
  'tag',
  'tags',
  'explore',
  'login',
  'signin',
  'signup',
  'register',
  'settings',
  'notifications',
  'messages',
  'help',
  'about',
  'privacy',
  'terms',
  'category',
  'categories',
  'topic',
  'topics',
])

const PROFILE_FIRST_SEGMENTS = new Set([
  'in',
  'company',
  'companies',
  'school',
  'schools',
  'showcase',
  'user',
  'users',
  'u',
  'people',
  'profile',
  'profiles',
  'groups',
  'group',
  'r',
  'i',
])

export interface WebPostDraft {
  text: string
  author: string | null
  url: string | null
  linkSource: 'element' | 'none'
}

export interface WebPostContent extends WebPostDraft {
  hiring: boolean
}

export interface WebPostContext {
  root?: Document | Element
  total?: number
  url?: URL
  base?: string
}

type PostKind = 'x' | 'reddit' | 'article'

interface LinkInfo {
  anchor: Element
  address: string
  url: URL
}

function isDocument(root: Document | Element): root is Document {
  return root.nodeType === 9
}

function allMatching(root: Document | Element, selector: string): Element[] {
  const found = Array.from(root.querySelectorAll(selector))
  if (!isDocument(root) && root.matches(selector)) found.unshift(root)
  return found
}

function outermost(elements: Element[]): Element[] {
  return elements.filter((element) => !elements.some((other) => other !== element && other.contains(element)))
}

function visibleLength(element: Element): number {
  return (element.textContent ?? '').replace(/\s+/g, '').length
}

function isListLike(element: Element): boolean {
  const children = Array.from(element.querySelectorAll(ARTICLE_SELECTOR)).filter(
    (child) => child.parentElement?.closest(ARTICLE_SELECTOR) === element,
  )
  if (children.length < 2) return false
  const signatures = new Map<string, number>()
  let strong = 0
  for (const child of children) {
    strong += 1
    const signature = `${child.tagName}.${child.getAttribute('class')?.trim() ?? ''}`
    signatures.set(signature, (signatures.get(signature) ?? 0) + 1)
  }
  const repeated = strong >= 2 || Math.max(...signatures.values()) >= 2
  if (!repeated) return false
  const total = visibleLength(element)
  const inChildren = children.reduce((sum, child) => sum + visibleLength(child), 0)
  return total - inChildren < Math.max(200, total * 0.2)
}

export function findWebPosts(root: Document | Element): Element[] {
  const xPosts = outermost(allMatching(root, X_SELECTOR))
  const redditPosts = outermost(allMatching(root, REDDIT_SELECTOR))
  const genericCandidates = allMatching(root, ARTICLE_SELECTOR).filter((element) => {
    if (element.matches(X_SELECTOR) || element.closest(X_SELECTOR)) return false
    if (element.matches(REDDIT_SELECTOR) || element.closest(REDDIT_SELECTOR)) return false
    return true
  })
  const generic = outermost(genericCandidates.filter((element) => !isListLike(element)))
  const combined = Array.from(new Set([...xPosts, ...redditPosts, ...generic]))
  combined.sort((a, b) => {
    if (a === b) return 0
    const position = a.compareDocumentPosition(b)
    return position & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1
  })
  return combined
}

function kindOf(post: Element): PostKind {
  if (post.matches(X_SELECTOR)) return 'x'
  if (post.matches(REDDIT_SELECTOR)) return 'reddit'
  return 'article'
}

function normalize(value: string): string {
  return value.replace(/\s+/g, ' ').trim()
}

function readXAuthor(post: Element, base: string): string | null {
  const box = post.querySelector('[data-testid="User-Name"]')
  if (!box) return null
  const profileAnchors = Array.from(box.querySelectorAll('a[href]')).filter((anchor) => {
    const raw = (anchor.getAttribute('href') ?? '').trim()
    if (!raw || raw.startsWith('#')) return false
    try {
      const url = new URL(raw, base)
      return /^\/[A-Za-z0-9_]{1,30}\/?$/.test(url.pathname)
    } catch {
      return false
    }
  })
  const sources: Element[] = profileAnchors.length > 0 ? profileAnchors : [box]
  for (const source of sources) {
    const lines = readText(source)
      .split(/\n+/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
    for (const line of lines) {
      if (line.startsWith('@') || line === '·') continue
      const cleaned = line.replace(/\s*@[A-Za-z0-9_]+\s*$/u, '').trim()
      if (cleaned && !cleaned.startsWith('@')) return cleaned
    }
  }
  return null
}

function readPostText(post: Element, kind: PostKind): string {
  if (kind === 'x') {
    const textElement = post.querySelector('[data-testid="tweetText"]')
    return textElement ? readText(textElement) : ''
  }
  if (kind === 'reddit') {
    const body = post.querySelector(
      '[slot="text-body"], [data-testid="post-content"], [id*="post-rtjson-content"], .md',
    )
    if (body) {
      const text = readText(body)
      if (text) return text
    }
    const titleAttr = post.getAttribute('post-title') ?? post.getAttribute('title') ?? ''
    const titleText = normalize(titleAttr)
    if (titleText) return titleText
    return readText(post)
  }
  return readText(post)
}

function readPostAuthor(post: Element, kind: PostKind, base: string): string | null {
  if (kind === 'x') return readXAuthor(post, base)
  if (kind === 'reddit') {
    const attr = normalize(
      post.getAttribute('author') ?? post.getAttribute('author-name') ?? '',
    )
    if (attr) return attr
    const authorEl = post.querySelector(AUTHOR_SELECTOR)
    if (authorEl) return normalize(readText(authorEl)) || null
    return null
  }
  const authorEl = post.querySelector(AUTHOR_SELECTOR)
  if (authorEl) return normalize(readText(authorEl)) || null
  return null
}

function linksIn(container: Element, base: string): LinkInfo[] {
  const anchors = Array.from(container.querySelectorAll('a[href]'))
  if (container.matches('a[href]')) anchors.unshift(container)
  const links: LinkInfo[] = []
  for (const anchor of anchors) {
    const raw = (anchor.getAttribute('href') ?? '').trim()
    if (!raw || raw.startsWith('#') || /^javascript:/i.test(raw)) continue
    const address = cleanAddress(raw, base)
    if (!address) continue
    try {
      links.push({ anchor, address, url: new URL(address) })
    } catch {
      // Keep looking at other links.
    }
  }
  return links
}

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment)
  } catch {
    return segment
  }
}

function isRejectedPermalink(url: URL, currentAddress: string | null): boolean {
  if (url.pathname === '/' || url.pathname === '') return true
  const segments = url.pathname
    .split('/')
    .filter((segment) => segment.length > 0)
    .map((segment) => decodeSegment(segment).toLowerCase())
  const first = segments[0] ?? ''
  const looksPost = POST_URL_RE.test(`${url.pathname}${url.search}`)
  if (REJECTED_FIRST_SEGMENTS.has(first)) return true
  if ((first === 'home' || first === 'feed') && !looksPost) return true
  if (PROFILE_FIRST_SEGMENTS.has(first) && !looksPost) return true
  if (!looksPost && segments.length <= 1 && url.href !== currentAddress) return true
  return false
}

function containsCollectedJobLink(post: Element, base: string, currentAddresses: Set<string>): boolean {
  for (const anchor of Array.from(post.querySelectorAll('a[href]'))) {
    const raw = (anchor.getAttribute('href') ?? '').trim()
    if (!raw || raw.startsWith('#') || /^javascript:/i.test(raw)) continue
    const address = jobAddress(raw, base)
    if (address && !currentAddresses.has(address)) return true
  }
  return false
}

function findXPermalink(post: Element, base: string): string | null {
  const links = linksIn(post, base)
  const statusLinks = links.filter((link) => /\/status(?:es)?\/\d+/i.test(link.url.pathname))
  if (statusLinks.length === 0) return null
  const profileNames = new Set<string>()
  const userBox = post.querySelector('[data-testid="User-Name"]')
  if (userBox) {
    for (const anchor of Array.from(userBox.querySelectorAll('a[href]'))) {
      const raw = (anchor.getAttribute('href') ?? '').trim()
      if (!raw) continue
      try {
        const name = new URL(raw, base).pathname.split('/').filter(Boolean)[0]
        if (name) profileNames.add(name.toLowerCase())
      } catch {
        // Ignore a bad profile link.
      }
    }
  }
  const ownStatus = statusLinks.filter((link) => {
    const first = link.url.pathname.split('/').filter(Boolean)[0]
    return first ? profileNames.has(first.toLowerCase()) : false
  })
  const pool = ownStatus.length > 0 ? ownStatus : statusLinks
  const preferred = pool.find((link) => link.anchor.querySelector('time') !== null) ?? pool[0]
  return preferred?.address ?? null
}

function findRedditPermalink(post: Element, base: string, currentAddress: string | null): string | null {
  const attr = (post.getAttribute('permalink') ?? post.getAttribute('content-href') ?? '').trim()
  if (attr && !attr.startsWith('#')) {
    const address = cleanAddress(attr, base)
    if (address) {
      try {
        if (!isRejectedPermalink(new URL(address), currentAddress)) return address
      } catch {
        // Fall through to anchors.
      }
    }
  }
  const link = linksIn(post, base).find(
    (candidate) =>
      /\/comments\//i.test(candidate.url.pathname) &&
      !isRejectedPermalink(candidate.url, currentAddress),
  )
  return link?.address ?? null
}

function findArticlePermalink(
  post: Element,
  base: string,
  currentAddress: string | null,
): string | null {
  const links = linksIn(post, base).filter(
    (link) => !isRejectedPermalink(link.url, currentAddress),
  )
  if (links.length === 0) return null
  const timeLink = links.find((link) => link.anchor.querySelector('time') !== null)
  if (timeLink) return timeLink.address
  const headingLink = links.find((link) => link.anchor.closest(HEADING_SELECTOR) !== null)
  if (headingLink) return headingLink.address
  if (currentAddress) {
    const selfLink = links.find((link) => link.address === currentAddress)
    if (selfLink) return selfLink.address
  }
  const patternLink = links.find((link) => POST_URL_RE.test(`${link.url.pathname}${link.url.search}`))
  return patternLink?.address ?? null
}

function isPageSubject(post: Element, root: Document | Element, doc: Document): boolean {
  const heading = post.querySelector('h1') ?? post.querySelector('h2, h3, [role="heading"]')
  const headingText = heading ? normalize(readText(heading)).toLowerCase() : ''
  const title = normalize(doc.title).toLowerCase()
  if (headingText.length >= 4 && title.length > 0 && title.includes(headingText)) return true
  const h1s = allMatching(root, 'h1')
  if (h1s.length === 1 && h1s[0] && post.contains(h1s[0])) return true
  return false
}

export function readWebPostContent(post: Element, context: WebPostContext = {}): WebPostContent | null {
  const doc = post.ownerDocument
  const base =
    context.base ??
    context.url?.href ??
    doc.defaultView?.location.href ??
    (typeof location !== 'undefined' ? location.href : '')
  if (!base) return null
  try {
    new URL(base)
  } catch {
    return null
  }
  const currentClean = cleanAddress(base, base)
  const currentAddresses = new Set<string>()
  if (currentClean) currentAddresses.add(currentClean)
  const currentJob = jobAddress(base, base)
  if (currentJob) currentAddresses.add(currentJob)
  if (containsCollectedJobLink(post, base, currentAddresses)) return null

  const kind = kindOf(post)
  const text = readPostText(post, kind).trim()
  if (!text) return null
  const hiring = isHiringPost(text)
  const author = readPostAuthor(post, kind, base)

  let url: string | null
  let linkSource: 'element' | 'none' = 'none'
  if (kind === 'x') {
    url = findXPermalink(post, base)
  } else if (kind === 'reddit') {
    url = findRedditPermalink(post, base, currentClean)
  } else {
    url = findArticlePermalink(post, base, currentClean)
  }
  if (url) {
    linkSource = 'element'
  } else {
    const root = context.root ?? doc
    const total = context.total ?? findWebPosts(root).length
    if (total === 1 && isPageSubject(post, root, doc)) {
      const pageAddress = cleanAddress(base, base)
      if (pageAddress) {
        url = pageAddress
        linkSource = 'none'
      }
    }
  }

  return { text, author, url, linkSource, hiring }
}

export function readWebPost(post: Element, context: WebPostContext = {}): WebPostDraft | null {
  const content = readWebPostContent(post, context)
  if (!content || !content.hiring) return null
  return {
    text: content.text,
    author: content.author,
    url: content.url,
    linkSource: content.linkSource,
  }
}

export function readWebPosts(root: Document | Element): WebPostDraft[] {
  const elements = findWebPosts(root)
  const drafts: WebPostDraft[] = []
  for (const element of elements) {
    const draft = readWebPost(element, { root, total: elements.length })
    if (draft) drafts.push(draft)
  }
  return drafts
}
