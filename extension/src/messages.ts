import type {
  Audience,
  CollectedPost,
  LinkSource,
  PostKind,
  ScanStats,
} from './types'

export interface SendCounts {
  total: number
  sent: number
  refused: number
  failed: number
}

export type SendState =
  | { status: 'idle' }
  | { status: 'sending'; total: number; done: number }
  | { status: 'done'; counts: SendCounts; reason: string | null }

export interface StoredPost extends CollectedPost {
  problem: string | null
}

export interface ScanReport {
  cardCount: number
  stats: ScanStats
  /** Posts on this tab that are not listed, because they were sent or removed before. */
  known: CollectedPost[]
}

export interface PanelState {
  scanning: boolean
  posts: StoredPost[]
  sendState: SendState
  scanReport: ScanReport | null
}

export type PanelMessage =
  | { type: 'GET_STATE'; tabId: number | null }
  | { type: 'SET_SCANNING'; on: boolean }
  | { type: 'SEND_POSTS'; keys: string[] }
  | { type: 'REMOVE_POST'; key: string }
  /** `keys` clears only these posts, otherwise the whole list. */
  | { type: 'CLEAR_LIST'; keys?: string[] }
  | { type: 'ADD_PAGE'; page: { url: string; title: string } }
  | { type: 'SHOW_AGAIN'; tabId: number }

export type ContentMessage = {
  type: 'REPORT_POSTS'
  posts: CollectedPost[]
  stats: ScanStats
  cardCount: number
}

export type BackgroundMessage = { type: 'SCANNING_OFF' }

/** From the background to the panels, after a click on the icon: the browser has finished opening the panel. */
export interface PanelShownMessage {
  type: 'PANEL_SHOWN'
  windowId: number
}

export function isPanelShown(raw: unknown, windowId: number): raw is PanelShownMessage {
  return isRecord(raw) && raw.type === 'PANEL_SHOWN' && raw.windowId === windowId
}

export type ExtensionMessage = PanelMessage | ContentMessage | BackgroundMessage

export interface SenderInfo {
  id?: string
  tab?: { id?: number }
  url?: string
}

const KINDS: readonly PostKind[] = ['POST', 'JOB', 'PAGE']
const AUDIENCES: readonly Audience[] = ['PUBLIC', 'LIMITED', 'UNKNOWN']
const LINK_SOURCES: readonly LinkSource[] = ['element', 'comment', 'address', 'page-data', 'none']
const MAX_TEXT = 20_000
/** The server's longest sourceUrl, plus the `page:` prefix of a page key. */
const MAX_ADDRESS = 2048
const MAX_KEY = MAX_ADDRESS + 'page:'.length

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isString(value: unknown): value is string {
  return typeof value === 'string'
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string'
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

function isOneOf<T extends string>(value: unknown, allowed: readonly T[]): value is T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value)
}

function isCollectedPost(value: unknown): value is CollectedPost {
  if (!isRecord(value)) return false
  return (
    isString(value.key) &&
    value.key.length > 0 &&
    value.key.length <= MAX_KEY &&
    isOneOf(value.kind, KINDS) &&
    isNullableString(value.url) &&
    isOneOf(value.linkSource, LINK_SOURCES) &&
    isString(value.text) &&
    value.text.length <= MAX_TEXT &&
    typeof value.cutOff === 'boolean' &&
    isNullableString(value.author) &&
    isNullableString(value.title) &&
    isNullableString(value.company) &&
    isNullableString(value.location) &&
    isOneOf(value.audience, AUDIENCES) &&
    typeof value.collectedAt === 'number' &&
    Number.isFinite(value.collectedAt)
  )
}

function isStats(value: unknown): value is ScanStats {
  if (!isRecord(value)) return false
  if (
    !isNonNegativeInt(value.seen) ||
    !isNonNegativeInt(value.hiring) ||
    !isNonNegativeInt(value.jobs) ||
    !isNonNegativeInt(value.cutOff)
  ) {
    return false
  }
  if (!isRecord(value.links) || !isRecord(value.audience)) return false
  for (const source of LINK_SOURCES) {
    if (!isNonNegativeInt(value.links[source])) return false
  }
  for (const audience of AUDIENCES) {
    if (!isNonNegativeInt(value.audience[audience])) return false
  }
  if (!Array.isArray(value.grew) || value.grew.length > 20) return false
  return value.grew.every(
    (entry) => isRecord(entry) && isNonNegativeInt(entry.before) && isNonNegativeInt(entry.after),
  )
}

export function isScanReport(value: unknown): value is ScanReport {
  if (!isRecord(value)) return false
  if (!isNonNegativeInt(value.cardCount) || !isStats(value.stats) || !Array.isArray(value.known)) return false
  return value.known.every((post) => isCollectedPost(post))
}

export function isSendState(value: unknown): value is SendState {
  if (!isRecord(value)) return false
  if (value.status === 'idle') return true
  if (value.status === 'sending') {
    return isNonNegativeInt(value.total) && isNonNegativeInt(value.done)
  }
  if (value.status === 'done') {
    if (!isRecord(value.counts)) return false
    return (
      isNonNegativeInt(value.counts.total) &&
      isNonNegativeInt(value.counts.sent) &&
      isNonNegativeInt(value.counts.refused) &&
      isNonNegativeInt(value.counts.failed) &&
      isNullableString(value.reason)
    )
  }
  return false
}

function readKeys(raw: unknown): string[] | null {
  if (!Array.isArray(raw) || raw.length > 300) return null
  const keys: string[] = []
  for (const key of raw) {
    if (!isString(key) || key.length === 0 || key.length > MAX_KEY) return null
    keys.push(key)
  }
  return keys
}

export function parseExtensionMessage(raw: unknown): ExtensionMessage | null {
  if (!isRecord(raw) || !isString(raw.type)) return null
  switch (raw.type) {
    case 'GET_STATE': {
      if (raw.tabId !== null && !isNonNegativeInt(raw.tabId)) return null
      return { type: 'GET_STATE', tabId: raw.tabId }
    }
    case 'SET_SCANNING': {
      if (typeof raw.on !== 'boolean') return null
      return { type: 'SET_SCANNING', on: raw.on }
    }
    case 'SEND_POSTS': {
      const keys = readKeys(raw.keys)
      return keys && { type: 'SEND_POSTS', keys }
    }
    case 'REMOVE_POST': {
      if (!isString(raw.key) || raw.key.length === 0 || raw.key.length > MAX_KEY) return null
      return { type: 'REMOVE_POST', key: raw.key }
    }
    case 'CLEAR_LIST': {
      if (raw.keys === undefined) return { type: 'CLEAR_LIST' }
      const keys = readKeys(raw.keys)
      return keys && { type: 'CLEAR_LIST', keys }
    }
    case 'ADD_PAGE': {
      if (!isRecord(raw.page) || !isString(raw.page.url) || !isString(raw.page.title)) return null
      if (raw.page.url.length > MAX_ADDRESS || raw.page.title.length > MAX_TEXT) return null
      return { type: 'ADD_PAGE', page: { url: raw.page.url, title: raw.page.title } }
    }
    case 'SHOW_AGAIN': {
      if (!isNonNegativeInt(raw.tabId)) return null
      return { type: 'SHOW_AGAIN', tabId: raw.tabId }
    }
    case 'REPORT_POSTS': {
      if (!Array.isArray(raw.posts) || raw.posts.length > 300) return null
      const posts: CollectedPost[] = []
      for (const post of raw.posts) {
        if (!isCollectedPost(post)) return null
        posts.push(post)
      }
      if (!isStats(raw.stats) || !isNonNegativeInt(raw.cardCount)) return null
      return { type: 'REPORT_POSTS', posts, stats: raw.stats, cardCount: raw.cardCount }
    }
    case 'SCANNING_OFF':
      return { type: 'SCANNING_OFF' }
    default:
      return null
  }
}

const PANEL_TYPES = new Set<ExtensionMessage['type']>([
  'GET_STATE',
  'SET_SCANNING',
  'SEND_POSTS',
  'REMOVE_POST',
  'CLEAR_LIST',
  'ADD_PAGE',
  'SHOW_AGAIN',
])

/**
 * Only this extension's own senders are accepted; content scripts (which have a tab) can only
 * report posts, and a website (which has a page address) cannot send panel messages.
 */
export function isAllowedSender(message: ExtensionMessage, sender: SenderInfo, extensionId: string): boolean {
  if (!sender.id || sender.id !== extensionId) return false
  const ownExtensionPage =
    typeof sender.url === 'string' && sender.url.startsWith(`chrome-extension://${extensionId}/`)
  if (ownExtensionPage) return PANEL_TYPES.has(message.type)
  if (sender.tab !== undefined) return message.type === 'REPORT_POSTS'
  if (typeof sender.url === 'string') return false
  return PANEL_TYPES.has(message.type)
}
