import type { CollectedPost, LinkSource } from '../types'
import type { StoredPost } from '../messages'

const POSTS_KEY = 'posts'
const REMEMBERED_KEY = 'remembered'
const PROBLEMS_KEY = 'problems'
const MAX_POSTS = 300
const MAX_REMEMBERED = 2_000
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000

interface StoredShape {
  posts: CollectedPost[]
  remembered: string[]
  problems: Record<string, string>
}

const LINK_RANK: Record<LinkSource, number> = {
  none: 0,
  'page-data': 1,
  address: 2,
  comment: 3,
  element: 4,
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readShape(raw: Record<string, unknown>): StoredShape {
  const posts = Array.isArray(raw[POSTS_KEY]) ? (raw[POSTS_KEY] as CollectedPost[]) : []
  const rememberedRaw = raw[REMEMBERED_KEY]
  const remembered = Array.isArray(rememberedRaw)
    ? rememberedRaw.filter((key): key is string => typeof key === 'string')
    : []
  const problemsRaw = raw[PROBLEMS_KEY]
  const problems: Record<string, string> = {}
  if (isRecord(problemsRaw)) {
    for (const [key, value] of Object.entries(problemsRaw)) {
      if (typeof value === 'string') problems[key] = value
    }
  }
  return { posts, remembered, problems }
}

function addRemembered(remembered: string[], keys: string[]): string[] {
  const set = new Set(remembered)
  const next = [...remembered]
  for (const key of keys) {
    if (set.has(key)) continue
    set.add(key)
    next.push(key)
  }
  return next.length > MAX_REMEMBERED ? next.slice(next.length - MAX_REMEMBERED) : next
}

function mergePost(existing: CollectedPost, incoming: CollectedPost): CollectedPost {
  const useIncomingText = incoming.text.length > existing.text.length
  const useIncomingLink = LINK_RANK[incoming.linkSource] > LINK_RANK[existing.linkSource]
  const audience: CollectedPost['audience'] =
    existing.audience === 'LIMITED' || incoming.audience === 'LIMITED'
      ? 'LIMITED'
      : existing.audience === 'UNKNOWN'
        ? incoming.audience
        : existing.audience
  return {
    ...existing,
    text: useIncomingText ? incoming.text : existing.text,
    cutOff: useIncomingText ? incoming.cutOff : existing.cutOff,
    url: useIncomingLink ? incoming.url : existing.url,
    linkSource: useIncomingLink ? incoming.linkSource : existing.linkSource,
    author: existing.author ?? incoming.author,
    title: existing.title ?? incoming.title,
    company: existing.company ?? incoming.company,
    location: existing.location ?? incoming.location,
    audience,
    collectedAt: Math.min(existing.collectedAt, incoming.collectedAt),
  }
}

function mergeShape(
  shape: StoredShape,
  posts: CollectedPost[],
  options: { again?: boolean },
  currentNow: number,
): { shape: StoredShape; leftOut: CollectedPost[] } {
  const cutoff = currentNow - MAX_AGE_MS
  const remembered = new Set(shape.remembered)
  const leftOut: CollectedPost[] = []
  const byKey = new Map<string, CollectedPost>()
  for (const existing of shape.posts) {
    if (existing.collectedAt >= cutoff) byKey.set(existing.key, existing)
  }
  for (const incoming of posts) {
    if (remembered.has(incoming.key) && !options.again) {
      leftOut.push(incoming)
      continue
    }
    if (incoming.collectedAt < cutoff) continue
    const existing = byKey.get(incoming.key)
    byKey.set(incoming.key, existing ? mergePost(existing, incoming) : { ...incoming })
  }
  // One big job board can fill the list. Its unopened jobs make room first, not the posts read in full.
  const isListedJob = (post: CollectedPost) => Number(post.kind === 'JOB' && post.cutOff)
  const merged = [...byKey.values()]
    .sort((a, b) => isListedJob(a) - isListedJob(b) || b.collectedAt - a.collectedAt)
    .slice(0, MAX_POSTS)
    .sort((a, b) => b.collectedAt - a.collectedAt)
  const keptKeys = new Set(merged.map((post) => post.key))
  const problems: Record<string, string> = {}
  for (const [key, message] of Object.entries(shape.problems)) {
    if (keptKeys.has(key)) problems[key] = message
  }
  return {
    shape: { posts: merged, remembered: shape.remembered, problems },
    leftOut,
  }
}

/** The collected list, the remembered keys and problem sentences. All writes go through one queue. */
export function createStore(area: chrome.storage.StorageArea, now: () => number) {
  let queue: Promise<unknown> = Promise.resolve()

  function enqueue<T>(work: () => Promise<T>): Promise<T> {
    const result = queue.then(work, work)
    queue = result.then(
      () => undefined,
      () => undefined,
    )
    return result
  }

  async function read(): Promise<StoredShape> {
    const raw = await area.get([POSTS_KEY, REMEMBERED_KEY, PROBLEMS_KEY])
    return readShape(raw)
  }

  async function write(shape: StoredShape): Promise<void> {
    await area.set({
      [POSTS_KEY]: shape.posts,
      [REMEMBERED_KEY]: shape.remembered,
      [PROBLEMS_KEY]: shape.problems,
    })
  }

  return {
    /**
     * `again` also takes posts that were sent or removed before: the person asked for them. Gives
     * back the posts left out because they were sent or removed before.
     */
    merge(posts: CollectedPost[], options: { again?: boolean } = {}): Promise<CollectedPost[]> {
      return enqueue(async () => {
        const shape = await read()
        const currentNow = now()
        const result = mergeShape(shape, posts, options, currentNow)
        await write(result.shape)
        return result.leftOut
      })
    },

    /** Puts remembered posts back in the list at the current time and forgets their keys. */
    restore(posts: CollectedPost[]): Promise<void> {
      return enqueue(async () => {
        const shape = await read()
        const currentNow = now()
        const restoredKeys = new Set(posts.map((post) => post.key))
        const restored = posts.map((post) => ({ ...post, collectedAt: currentNow }))
        const result = mergeShape(
          { ...shape, remembered: shape.remembered.filter((key) => !restoredKeys.has(key)) },
          restored,
          {},
          currentNow,
        )
        await write(result.shape)
      })
    },

    list(): Promise<StoredPost[]> {
      return enqueue(async () => {
        const shape = await read()
        const cutoff = now() - MAX_AGE_MS
        return shape.posts
          .filter((post) => post.collectedAt >= cutoff)
          .sort((a, b) => b.collectedAt - a.collectedAt)
          .map((post) => ({ ...post, problem: shape.problems[post.key] ?? null }))
      })
    },

    remove(keys: string[], options: { remember?: boolean } = {}): Promise<void> {
      return enqueue(async () => {
        const shape = await read()
        const removed = new Set(keys)
        const posts = shape.posts.filter((post) => !removed.has(post.key))
        const remembered = options.remember === false ? shape.remembered : addRemembered(shape.remembered, keys)
        const problems: Record<string, string> = {}
        for (const [key, message] of Object.entries(shape.problems)) {
          if (!removed.has(key)) problems[key] = message
        }
        await write({ posts, remembered, problems })
      })
    },

    clear(): Promise<void> {
      return enqueue(async () => {
        const shape = await read()
        const keys = shape.posts.map((post) => post.key)
        await write({
          posts: [],
          remembered: addRemembered(shape.remembered, keys),
          problems: {},
        })
      })
    },

    setProblem(key: string, message: string | null): Promise<void> {
      return enqueue(async () => {
        const shape = await read()
        const problems = { ...shape.problems }
        if (message === null) delete problems[key]
        else problems[key] = message
        await write({ ...shape, problems })
      })
    },
  }
}

export type CollectedStore = ReturnType<typeof createStore>
