import { isSendState, type SendState } from '../messages'
import type { CollectedPost } from '../types'
import { createStore, type CollectedStore } from './store'

export const SEND_STATE_KEY = 'sendState'
const BATCH_SIZE = 10
const TIMEOUT_MS = 30_000
/** The server's limit for `clientId`, author, title, company and location. */
const MAX_FIELD = 200

const OUTCOMES = ['CREATED', 'PENDING', 'ALREADY_ADDED', 'REFUSED'] as const
type Outcome = (typeof OUTCOMES)[number]

interface BatchResult {
  clientId: string
  outcome: Outcome
  taskId: string | null
  error: { code: string; message: string } | null
}

let cachedStore: CollectedStore | null = null
let cachedArea: chrome.storage.StorageArea | null = null

/** The one store for the background, rebuilt if the storage area changes (tests). */
export function appStore(): CollectedStore {
  if (!cachedStore || cachedArea !== chrome.storage.local) {
    cachedArea = chrome.storage.local
    cachedStore = createStore(chrome.storage.local, Date.now)
  }
  return cachedStore
}

export async function readSendState(): Promise<SendState> {
  const raw = await chrome.storage.local.get(SEND_STATE_KEY)
  return isSendState(raw[SEND_STATE_KEY]) ? raw[SEND_STATE_KEY] : { status: 'idle' }
}

async function writeSendState(state: SendState): Promise<void> {
  await chrome.storage.local.set({ [SEND_STATE_KEY]: state })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseResults(raw: unknown): BatchResult[] | null {
  if (!isRecord(raw) || raw.success !== true || !isRecord(raw.data)) return null
  if (!Array.isArray(raw.data.results)) return null
  const results: BatchResult[] = []
  for (const entry of raw.data.results) {
    if (!isRecord(entry)) return null
    if (typeof entry.clientId !== 'string' || entry.clientId.length === 0) return null
    if (typeof entry.outcome !== 'string' || !(OUTCOMES as readonly string[]).includes(entry.outcome)) return null
    const outcome = entry.outcome as Outcome
    if (entry.taskId !== null && typeof entry.taskId !== 'string') return null
    let error: BatchResult['error'] = null
    if (outcome === 'REFUSED') {
      if (!isRecord(entry.error) || typeof entry.error.code !== 'string' || typeof entry.error.message !== 'string') {
        return null
      }
      error = { code: entry.error.code, message: entry.error.message }
    } else if (entry.error !== null) {
      return null
    }
    results.push({ clientId: entry.clientId, outcome, taskId: entry.taskId, error })
  }
  return results
}

function clip(value: string | null): string | null {
  return value === null ? null : value.slice(0, MAX_FIELD)
}

/** The post's key, or its place in the group when the key is a long page address. */
function clientIdOf(post: CollectedPost, index: number): string {
  return post.key.length <= MAX_FIELD ? post.key : `long:${index}`
}

function toBatchPost(post: CollectedPost, index: number) {
  return {
    clientId: clientIdOf(post, index),
    kind: post.kind,
    sourceUrl: post.url,
    text: post.text,
    cutOff: post.cutOff,
    author: clip(post.author),
    title: clip(post.title),
    company: clip(post.company),
    location: clip(post.location),
    audience: post.audience,
  }
}

type GroupResult =
  | { kind: 'ok'; results: BatchResult[] }
  | { kind: 'stop'; reason: string }

async function postGroup(group: CollectedPost[]): Promise<GroupResult> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  let response: Response
  try {
    response = await fetch(`${__JOBVAULT_URL__}/api/extractions/batch`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ posts: group.map(toBatchPost) }),
      signal: controller.signal,
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      return { kind: 'stop', reason: 'JobVault took too long to answer. Try again.' }
    }
    return { kind: 'stop', reason: 'JobVault could not be reached.' }
  } finally {
    clearTimeout(timer)
  }

  if (response.status !== 200) {
    switch (response.status) {
      case 401:
        return { kind: 'stop', reason: 'Sign in to JobVault to send posts.' }
      case 409:
        return { kind: 'stop', reason: 'Add a Gemini key in JobVault Profile before sending.' }
      case 503:
        return { kind: 'stop', reason: "JobVault's extraction service is unavailable. Try again later." }
      case 403:
        return { kind: 'stop', reason: 'JobVault refused this extension. Check the extension ID setting.' }
      case 400:
        return { kind: 'stop', reason: 'JobVault could not accept these posts.' }
      default:
        return { kind: 'stop', reason: 'JobVault could not take these posts.' }
    }
  }

  let parsed: unknown
  try {
    parsed = await response.json()
  } catch {
    return { kind: 'stop', reason: "JobVault's answer could not be read." }
  }
  const results = parseResults(parsed)
  if (!results || results.length !== group.length) {
    return { kind: 'stop', reason: "JobVault's answer could not be read." }
  }
  const keys = new Map(group.map((post, index) => [clientIdOf(post, index), post.key]))
  const named: BatchResult[] = []
  for (const result of results) {
    const key = keys.get(result.clientId)
    if (key === undefined) return { kind: 'stop', reason: "JobVault's answer could not be read." }
    keys.delete(result.clientId)
    named.push({ ...result, clientId: key })
  }
  return { kind: 'ok', results: named }
}

async function runSend(keys: string[]): Promise<SendState> {
  const store = appStore()
  const selectedKeys = new Set(keys)
  const selected = (await store.list()).filter((post) => selectedKeys.has(post.key))
  const total = selected.length
  if (total === 0) {
    const state: SendState = { status: 'done', counts: { total: 0, sent: 0, refused: 0, failed: 0 }, reason: null }
    await writeSendState(state)
    return state
  }

  let done = 0
  let sent = 0
  let refused = 0
  let reason: string | null = null
  await writeSendState({ status: 'sending', total, done })

  for (let index = 0; index < selected.length && reason === null; index += BATCH_SIZE) {
    const group = selected.slice(index, index + BATCH_SIZE)
    await writeSendState({ status: 'sending', total, done })
    const result = await postGroup(group)
    if (result.kind === 'stop') {
      reason = result.reason
      break
    }
    const byKey = new Map(group.map((post) => [post.key, post]))
    const succeeded: string[] = []
    const refusedPosts: { key: string; message: string }[] = []
    for (const entry of result.results) {
      if (entry.outcome === 'REFUSED') {
        refusedPosts.push({ key: entry.clientId, message: entry.error?.message ?? 'JobVault refused this post.' })
      } else {
        succeeded.push(entry.clientId)
      }
    }
    if (succeeded.length > 0) await store.remove(succeeded, { remember: true })
    for (const refusedPost of refusedPosts) {
      if (!byKey.has(refusedPost.key)) continue
      await store.setProblem(refusedPost.key, refusedPost.message)
      refused += 1
    }
    sent += succeeded.length
    done += group.length
    await writeSendState({ status: 'sending', total, done })
  }

  const state: SendState = {
    status: 'done',
    counts: { total, sent, refused, failed: total - sent - refused },
    reason,
  }
  await writeSendState(state)
  return state
}

let activeSend: Promise<SendState> | null = null

/** Sends ticked posts in groups of 10; a second call while one runs does nothing. */
export function sendPosts(keys: string[]): Promise<SendState> {
  if (activeSend) return activeSend
  activeSend = runSend(keys)
    .catch(async (error: unknown) => {
      console.error('[JobVault] Sending failed', error)
      return endSend('Something went wrong while sending. Try again.')
    })
    .finally(() => {
      activeSend = null
    })
  return activeSend
}

/** Closes a send that did not reach its end, so that the popup can be used again. */
async function endSend(reason: string): Promise<SendState> {
  const state = await readSendState()
  if (state.status !== 'sending') return state
  const { total, done } = state
  const ended: SendState = { status: 'done', counts: { total, sent: done, refused: 0, failed: total - done }, reason }
  await writeSendState(ended)
  return ended
}

/** The browser can stop the background in the middle of a send. Called when it starts again. */
export async function endInterruptedSend(): Promise<void> {
  if (!activeSend) await endSend('Sending was interrupted. Send the rest again.')
}
