import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CollectedPost } from '../types'

function fakeStorage() {
  const data: Record<string, unknown> = {}
  const clone = <T,>(value: T): T => structuredClone(value)
  const area = {
    get: (keys?: string | string[] | Record<string, unknown> | null) => {
      const list = Array.isArray(keys) ? keys : typeof keys === 'string' ? [keys] : Object.keys(data)
      const out: Record<string, unknown> = {}
      for (const key of list) if (key in data) out[key] = clone(data[key])
      return Promise.resolve(out)
    },
    set: (items: Record<string, unknown>) => {
      Object.assign(data, clone(items))
      return Promise.resolve()
    },
    remove: (keys: string | string[]) => {
      for (const key of Array.isArray(keys) ? keys : [keys]) delete data[key]
      return Promise.resolve()
    },
    clear: () => {
      for (const key of Object.keys(data)) delete data[key]
      return Promise.resolve()
    },
  }
  return {
    area: area as unknown as chrome.storage.StorageArea,
    data: () => data,
  }
}

interface FakeServer {
  data: Record<string, unknown>
  area: chrome.storage.StorageArea
}

function installChrome(): FakeServer {
  const storage = fakeStorage()
  ;(globalThis as unknown as { chrome: unknown }).chrome = {
    storage: { local: storage.area },
  }
  return { area: storage.area, data: storage.data() }
}

let server: FakeServer

beforeEach(() => {
  server = installChrome()
  vi.unstubAllGlobals()
})

function post(index: number, overrides: Partial<CollectedPost> = {}): CollectedPost {
  return {
    key: `post:urn:li:activity:730000000000000${String(index).padStart(4, '0')}`,
    kind: 'POST',
    url: `https://www.linkedin.com/feed/update/urn:li:activity:730000000000000${String(index).padStart(4, '0')}`,
    linkSource: 'element',
    text: `We are hiring a data analyst. Role: Data Analyst. Post ${index}.`,
    cutOff: false,
    author: 'Asha Rao',
    title: null,
    company: null,
    location: null,
    audience: 'UNKNOWN',
    collectedAt: Date.now() - index * 1000,
    ...overrides,
  }
}

function jsonResponse(body: unknown, status = 200): Response {
  return {
    status,
    ok: status >= 200 && status < 300,
    json: () => Promise.resolve(body),
  } as unknown as Response
}

interface BatchBody {
  posts: {
    clientId: string
    kind: string
    sourceUrl: string | null
    text: string
    cutOff: boolean
    author: string | null
    title: string | null
    company: string | null
    location: string | null
    audience: string
  }[]
}

function requestBody(init?: RequestInit): BatchBody {
  if (typeof init?.body !== 'string') throw new Error('expected a JSON string body')
  return JSON.parse(init.body) as BatchBody
}

function okResults(
  posts: { key?: string; clientId?: string }[],
  outcome: 'CREATED' | 'PENDING' | 'ALREADY_ADDED' = 'CREATED',
) {
  return {
    success: true,
    data: {
      results: posts.map((item) => {
        const clientId = item.clientId ?? item.key ?? ''
        return {
          clientId,
          outcome,
          taskId: outcome === 'CREATED' ? `task-${clientId}` : null,
          error: null,
        }
      }),
    },
  }
}

async function loadModule() {
  vi.resetModules()
  return import('./send')
}

describe('sendPosts', () => {
  it('sends 12 posts in two requests of 10 and 2, with credentials and the session cookie', async () => {
    const { appStore, sendPosts } = await loadModule()
    const store = appStore()
    const posts = Array.from({ length: 12 }, (_, index) => post(index))
    await store.merge(posts)
    const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
      const body = requestBody(init)
      return Promise.resolve(jsonResponse(okResults(body.posts, 'CREATED')))
    })
    vi.stubGlobal('fetch', fetchMock)

    const state = await sendPosts(posts.map((item) => item.key))
    expect(state).toEqual({
      status: 'done',
      counts: { total: 12, sent: 12, refused: 0, failed: 0 },
      reason: null,
    })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    const firstInit = fetchMock.mock.calls[0]?.[1]
    expect(fetchMock.mock.calls[0]?.[0]).toBe(`${'http://localhost:5173'}/api/extractions/batch`)
    expect(firstInit?.method).toBe('POST')
    expect(firstInit?.credentials).toBe('include')
    expect(firstInit?.headers).toEqual({ 'Content-Type': 'application/json' })
    const firstBody = requestBody(firstInit)
    const secondBody = requestBody(fetchMock.mock.calls[1]?.[1])
    expect(firstBody.posts).toHaveLength(10)
    expect(secondBody.posts).toHaveLength(2)
    expect(firstBody.posts[0]).toMatchObject({
      clientId: posts[0]?.key,
      kind: 'POST',
      sourceUrl: posts[0]?.url,
      text: posts[0]?.text,
      cutOff: false,
      author: 'Asha Rao',
      audience: 'UNKNOWN',
    })

    expect(await store.list()).toEqual([])
    await store.merge(posts)
    expect(await store.list()).toEqual([])
    expect(server.data.sendState).toMatchObject({ status: 'done' })
  })

  it('leaves CREATED/PENDING/ALREADY_ADDED posts out of the list and keeps REFUSED posts with their sentence', async () => {
    const { appStore, sendPosts } = await loadModule()
    const store = appStore()
    const posts = [post(1), post(2), post(3), post(4)]
    await store.merge(posts)
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init?: RequestInit) => {
        const body = requestBody(init)
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: {
              results: [
                { clientId: body.posts[0]?.clientId, outcome: 'CREATED', taskId: 't1', error: null },
                { clientId: body.posts[1]?.clientId, outcome: 'PENDING', taskId: 't2', error: null },
                {
                  clientId: body.posts[2]?.clientId,
                  outcome: 'REFUSED',
                  taskId: null,
                  error: { code: 'EXTRACTION_LIMIT_REACHED', message: 'Daily limit reached. Try again tomorrow.' },
                },
                { clientId: body.posts[3]?.clientId, outcome: 'ALREADY_ADDED', taskId: 't4', error: null },
              ],
            },
          }),
        )
      }),
    )
    const state = await sendPosts(posts.map((item) => item.key))
    expect(state).toEqual({
      status: 'done',
      counts: { total: 4, sent: 3, refused: 1, failed: 0 },
      reason: null,
    })
    const left = await store.list()
    expect(left).toHaveLength(1)
    expect(left[0]).toMatchObject({
      key: posts[2]?.key,
      problem: 'Daily limit reached. Try again tomorrow.',
    })
    // The refused post is not marked as sent, so it can be sent again later.
    await store.setProblem(posts[2]?.key ?? '', null)
    await store.remove([posts[2]?.key ?? ''], { remember: false })
    await store.merge([posts[2] as CollectedPost])
    expect(await store.list()).toHaveLength(1)
  })

  it('stops at the daily limit in the middle of a batch and leaves the rest behind one by one', async () => {
    const { appStore, sendPosts } = await loadModule()
    const store = appStore()
    const posts = [post(1), post(2), post(3), post(4), post(5)]
    await store.merge(posts)
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init?: RequestInit) => {
        const body = requestBody(init)
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: {
              results: body.posts.map((item, index) => ({
                clientId: item.clientId,
                outcome: index < 2 ? 'CREATED' : 'REFUSED',
                taskId: index < 2 ? `t${index}` : null,
                error: index < 2 ? null : { code: 'EXTRACTION_LIMIT_REACHED', message: 'Daily limit reached.' },
              })),
            },
          }),
        )
      }),
    )
    const state = await sendPosts(posts.map((item) => item.key))
    expect(state).toMatchObject({ status: 'done', counts: { total: 5, sent: 2, refused: 3, failed: 0 } })
    const left = await store.list()
    expect(left).toHaveLength(3)
    expect(left.every((item) => item.problem === 'Daily limit reached.')).toBe(true)
  })

  it.each([
    [401, 'Sign in'],
    [409, 'Gemini'],
    [503, 'unavailable'],
    [403, 'extension'],
    [400, 'could not accept'],
  ])('stops on HTTP %i and leaves the rest', async (status, sentencePart) => {
    const { appStore, sendPosts } = await loadModule()
    const store = appStore()
    const posts = Array.from({ length: 12 }, (_, index) => post(index))
    await store.merge(posts)
    const fetchMock = vi.fn(() => Promise.resolve(jsonResponse({}, status)))
    vi.stubGlobal('fetch', fetchMock)
    const state = await sendPosts(posts.map((item) => item.key))
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(state.status).toBe('done')
    if (state.status !== 'done') throw new Error('expected done')
    expect(state.reason).toContain(sentencePart)
    expect(state.counts).toMatchObject({ total: 12, sent: 0, refused: 0, failed: 12 })
    expect(await store.list()).toHaveLength(12)
  })

  it('stops on a network error and leaves the rest', async () => {
    const { appStore, sendPosts } = await loadModule()
    const store = appStore()
    const posts = [post(1), post(2)]
    await store.merge(posts)
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))))
    const state = await sendPosts(posts.map((item) => item.key))
    expect(state).toMatchObject({
      status: 'done',
      counts: { total: 2, sent: 0, refused: 0, failed: 2 },
    })
    if (state.status !== 'done') throw new Error('expected done')
    expect(state.reason).toContain('could not be reached')
    expect(await store.list()).toHaveLength(2)
  })

  it('stops after the 30-second timeout and leaves the rest', async () => {
    const { appStore, sendPosts } = await loadModule()
    const store = appStore()
    const posts = [post(1)]
    await store.merge(posts)
    vi.useFakeTimers()
    try {
      vi.stubGlobal(
        'fetch',
        vi.fn((_url: string, init?: RequestInit) => {
          return new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () =>
              reject(new DOMException('The operation was aborted.', 'AbortError')),
            )
          })
        }),
      )
      const pending = sendPosts(posts.map((item) => item.key))
      await vi.advanceTimersByTimeAsync(30_000)
      const state = await pending
      expect(state).toMatchObject({ status: 'done', counts: { total: 1, sent: 0, failed: 1 } })
      if (state.status !== 'done') throw new Error('expected done')
      expect(state.reason).toContain('long to answer')
      expect(await store.list()).toHaveLength(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('stops on an unreadable answer and leaves the rest', async () => {
    const { appStore, sendPosts } = await loadModule()
    const store = appStore()
    const posts = [post(1), post(2)]
    await store.merge(posts)
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          jsonResponse({
            success: true,
            data: { results: [{ clientId: posts[0]?.key, outcome: 'MAYBE', taskId: null, error: null }] },
          }),
        ),
      ),
    )
    const state = await sendPosts(posts.map((item) => item.key))
    expect(state).toMatchObject({ status: 'done', counts: { total: 2, sent: 0, failed: 2 } })
    if (state.status !== 'done') throw new Error('expected done')
    expect(state.reason).toContain('could not be read')
    expect(await store.list()).toHaveLength(2)
  })

  it('does nothing on a second call while one is running, and shows progress in storage', async () => {
    const { appStore, sendPosts, readSendState } = await loadModule()
    const store = appStore()
    const posts = [post(1)]
    await store.merge(posts)
    let release: (value: Response) => void = () => undefined
    const fetchMock = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          release = resolve
        }),
    )
    vi.stubGlobal('fetch', fetchMock)
    const first = sendPosts(posts.map((item) => item.key))
    const second = sendPosts(posts.map((item) => item.key))
    await vi.waitFor(async () => {
      expect((await readSendState()).status).toBe('sending')
    })
    expect((await readSendState()).status).toBe('sending')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    release(jsonResponse(okResults(posts)))
    const [firstState, secondState] = await Promise.all([first, second])
    expect(firstState).toEqual(secondState)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(await readSendState()).toMatchObject({ status: 'done', counts: { sent: 1 } })
  })

  it('handles a fetch body that is not JSON', async () => {
    const { appStore, sendPosts } = await loadModule()
    const store = appStore()
    const posts = [post(1)]
    await store.merge(posts)
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve({
          status: 200,
          ok: true,
          json: () => Promise.reject(new SyntaxError('Unexpected token')),
        } as unknown as Response),
      ),
    )
    const state = await sendPosts(posts.map((item) => item.key))
    expect(state).toMatchObject({ status: 'done', counts: { total: 1, sent: 0, failed: 1 } })
    if (state.status !== 'done') throw new Error('expected done')
    expect(state.reason).toContain('could not be read')
  })
})

describe('what is sent', () => {
  it('keeps to the limits of the server, so one long line does not block its whole group', async () => {
    const { appStore, sendPosts } = await loadModule()
    const longKey = `page:https://example.test/${'a'.repeat(400)}`
    await appStore().merge([post(1, { key: longKey, kind: 'PAGE', text: '', title: 'T'.repeat(500), company: 'C'.repeat(300) }), post(2)])
    let sent: BatchBody['posts'] = []
    vi.stubGlobal('fetch', vi.fn((_url: string, init?: RequestInit) => {
      sent = requestBody(init).posts
      return Promise.resolve(jsonResponse(okResults(sent)))
    }))
    const state = await sendPosts([longKey, post(2).key])
    for (const item of sent) {
      expect(item.clientId.length).toBeLessThanOrEqual(200)
      expect(item.title?.length ?? 0).toBeLessThanOrEqual(200)
      expect(item.company?.length ?? 0).toBeLessThanOrEqual(200)
    }
    expect(state).toMatchObject({ status: 'done', counts: { sent: 2, failed: 0 } })
    expect(await appStore().list()).toEqual([])
  })

  it('does not stay "sending" when something unexpected fails', async () => {
    const { appStore, readSendState, sendPosts } = await loadModule()
    await appStore().merge([post(1)])
    vi.stubGlobal('fetch', vi.fn((_url: string, init?: RequestInit) => Promise.resolve(jsonResponse(okResults(requestBody(init).posts)))))
    vi.spyOn(appStore(), 'remove').mockRejectedValueOnce(new Error('storage is full'))
    await sendPosts([post(1).key])
    expect(await readSendState()).toMatchObject({ status: 'done', counts: { failed: 1 }, reason: expect.any(String) as string })
  })
})
