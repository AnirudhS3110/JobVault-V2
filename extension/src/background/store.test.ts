import { describe, expect, it } from 'vitest'
import { createStore } from './store'
import type { CollectedPost } from '../types'

function fakeArea() {
  let data: Record<string, unknown> = {}
  const clone = <T,>(value: T): T => structuredClone(value)
  return {
    data: () => data,
    get: (keys?: string | string[] | Record<string, unknown> | null) => {
      const list = Array.isArray(keys) ? keys : typeof keys === 'string' ? [keys] : Object.keys(data)
      const out: Record<string, unknown> = {}
      for (const key of list) {
        if (key in data) out[key] = clone(data[key])
      }
      return Promise.resolve(out)
    },
    set: (items: Record<string, unknown>) => {
      data = { ...data, ...clone(items) }
      return Promise.resolve()
    },
    remove: (keys: string | string[]) => {
      for (const key of Array.isArray(keys) ? keys : [keys]) delete data[key]
      return Promise.resolve()
    },
    clear: () => {
      data = {}
      return Promise.resolve()
    },
  } as unknown as chrome.storage.StorageArea
}

function post(overrides: Partial<CollectedPost> & { key: string }): CollectedPost {
  return {
    kind: 'POST',
    url: null,
    linkSource: 'none',
    text: 'We are hiring a data analyst. Role: Data Analyst.',
    cutOff: false,
    author: 'Asha Rao',
    title: null,
    company: null,
    location: null,
    audience: 'UNKNOWN',
    collectedAt: 9 * 24 * 60 * 60 * 1000,
    ...overrides,
  }
}

const DAY = 24 * 60 * 60 * 1000

describe('createStore', () => {
  it('merges new posts, keeps the longer text, the better link and the first date', async () => {
    const area = fakeArea()
    const store = createStore(area, () => 10 * DAY)
    await store.merge([
      post({
        key: 'post:a',
        url: null,
        linkSource: 'none',
        text: 'short',
        collectedAt: 8 * DAY,
        audience: 'UNKNOWN',
      }),
    ])
    await store.merge([
      post({
        key: 'post:a',
        url: 'https://www.linkedin.com/feed/update/urn:li:activity:1',
        linkSource: 'element',
        text: 'a much longer text',
        cutOff: true,
        collectedAt: 9 * DAY,
        author: null,
        audience: 'LIMITED',
      }),
    ])
    // A later merge with a weaker link and shorter text does not replace them.
    await store.merge([
      post({
        key: 'post:a',
        url: 'https://www.linkedin.com/feed/update/urn:li:activity:2',
        linkSource: 'page-data',
        text: 'short',
        collectedAt: 9 * DAY,
        author: 'Ravi Kumar',
      }),
    ])

    const [merged] = await store.list()
    expect(merged).toMatchObject({
      key: 'post:a',
      url: 'https://www.linkedin.com/feed/update/urn:li:activity:1',
      linkSource: 'element',
      text: 'a much longer text',
      cutOff: true,
      author: 'Asha Rao',
      audience: 'LIMITED',
      collectedAt: 8 * DAY,
      problem: null,
    })
  })

  it('lists newest first, keeps at most 300 posts and drops posts older than 7 days', async () => {
    const area = fakeArea()
    let now = 10 * DAY
    const store = createStore(area, () => now)
    const posts = Array.from({ length: 305 }, (_, index) =>
      post({ key: `post:${index}`, collectedAt: now - index * 1000 }),
    )
    await store.merge(posts)
    let list = await store.list()
    expect(list).toHaveLength(300)
    expect(list[0]?.key).toBe('post:0')
    expect(list[list.length - 1]?.key).toBe('post:299')

    await store.merge([
      post({ key: 'post:old', collectedAt: now - 8 * DAY }),
      post({ key: 'post:recent', collectedAt: now - 1000, text: 'a recent post' }),
    ])
    list = await store.list()
    expect(list.find((item) => item.key === 'post:old')).toBeUndefined()
    expect(list.find((item) => item.key === 'post:recent')).toBeDefined()

    now = 20 * DAY
    expect(await store.list()).toHaveLength(0)
  })

  it('remembers sent and cleared keys and never collects them again', async () => {
    const area = fakeArea()
    const store = createStore(area, () => 10 * DAY)
    await store.merge([post({ key: 'post:a' }), post({ key: 'post:b' }), post({ key: 'post:c' })])
    await store.remove(['post:a'], { remember: true })
    await store.merge([post({ key: 'post:a', text: 'again' })])
    expect((await store.list()).map((item) => item.key).sort()).toEqual(['post:b', 'post:c'])

    await store.remove(['post:b'], { remember: false })
    await store.merge([post({ key: 'post:b', text: 'collected again' })])
    expect((await store.list()).map((item) => item.key).sort()).toEqual(['post:b', 'post:c'])

    await store.clear()
    expect(await store.list()).toEqual([])
    await store.merge([post({ key: 'post:b' }), post({ key: 'post:c' }), post({ key: 'post:d' })])
    expect((await store.list()).map((item) => item.key)).toEqual(['post:d'])
  })

  it('returns the left-out posts themselves when they were remembered', async () => {
    const area = fakeArea()
    const store = createStore(area, () => 10 * DAY)
    await store.remove(['post:a'], { remember: true })
    const leftOut = post({ key: 'post:a', text: 'remembered copy' })
    const fresh = post({ key: 'post:b' })

    const result = await store.merge([leftOut, fresh])

    expect(result).toEqual([leftOut])
    expect((await store.list()).map((item) => item.key)).toEqual(['post:b'])
  })

  it('restores remembered posts at the current time, forgets them, and keeps them listed when reported again', async () => {
    const area = fakeArea()
    let now = 10 * DAY
    const store = createStore(area, () => now)
    await store.merge([post({ key: 'post:a', collectedAt: 9 * DAY })])
    await store.remove(['post:a'], { remember: true })
    const leftOut = await store.merge([post({ key: 'post:a', collectedAt: 9 * DAY, text: 'seen again' })])
    expect(leftOut.map((item) => item.key)).toEqual(['post:a'])

    now = 12 * DAY
    await store.restore(leftOut)
    const [restored] = await store.list()
    expect(restored).toMatchObject({ key: 'post:a', collectedAt: 12 * DAY, text: 'seen again' })

    now = 13 * DAY
    expect(await store.merge([post({ key: 'post:a', collectedAt: 13 * DAY, text: 'seen again and edited' })])).toEqual([])
    expect((await store.list()).some((item) => item.key === 'post:a')).toBe(true)

    await store.remove(['post:a'], { remember: true })
    expect(await store.list()).toEqual([])
    const hiddenAgain = await store.merge([post({ key: 'post:a', collectedAt: 13 * DAY })])
    expect(hiddenAgain.map((item) => item.key)).toEqual(['post:a'])
    expect(await store.list()).toEqual([])
  })

  it('restores old posts even when their original date is older than seven days', async () => {
    const area = fakeArea()
    let now = 10 * DAY
    const store = createStore(area, () => now)
    const old = post({ key: 'post:old', collectedAt: 1 * DAY })
    await store.remove(['post:old'], { remember: true })
    now = 20 * DAY

    await store.restore([old])

    expect((await store.list())[0]).toMatchObject({ key: 'post:old', collectedAt: 20 * DAY })
  })

  it('keeps at most 2,000 remembered keys', async () => {
    const area = fakeArea()
    const store = createStore(area, () => 10 * DAY)
    const keys = Array.from({ length: 2001 }, (_, index) => `text:key${index}`)
    await store.remove(keys, { remember: true })
    await store.merge([post({ key: 'text:key0', text: 'forgotten, so collectable' }), post({ key: 'text:key2000' })])
    const listed = await store.list()
    expect(listed.map((item) => item.key)).toEqual(['text:key0'])
  })

  it('stores and clears a problem sentence on a post', async () => {
    const area = fakeArea()
    const store = createStore(area, () => 10 * DAY)
    await store.merge([post({ key: 'post:a' })])
    await store.setProblem('post:a', 'Daily limit reached. Try again tomorrow.')
    expect((await store.list())[0]?.problem).toBe('Daily limit reached. Try again tomorrow.')
    await store.setProblem('post:a', null)
    expect((await store.list())[0]?.problem).toBeNull()
  })

  it('serialises two merges at the same time so neither overwrites the other', async () => {
    const area = fakeArea()
    const store = createStore(area, () => 10 * DAY)
    await Promise.all([
      store.merge([post({ key: 'post:a', collectedAt: 9 * DAY })]),
      store.merge([post({ key: 'post:b', collectedAt: 10 * DAY })]),
    ])
    const keys = (await store.list()).map((item) => item.key)
    expect(keys).toEqual(['post:b', 'post:a'])
  })

  it('keeps the posts read in full when a big job board fills the list', async () => {
    const store = createStore(fakeArea(), () => 10_000)
    await store.merge([post({ key: 'read', collectedAt: 1 })])
    const board = Array.from({ length: 320 }, (_, i) =>
      post({ key: `job-${i}`, kind: 'JOB', cutOff: true, collectedAt: 100 + i }),
    )
    await store.merge(board)
    const keys = (await store.list()).map((item) => item.key)
    expect(keys).toHaveLength(300)
    expect(keys[0]).toBe('job-319')
    expect(keys).toContain('read')
  })
})
