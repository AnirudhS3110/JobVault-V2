import { beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyStats, type CollectedPost } from '../types'

const ID = 'dkbeagedmaoafbmjlfebanbjnopghmdc'
const PANEL: chrome.runtime.MessageSender = { id: ID, url: `chrome-extension://${ID}/panel.html` }
const FEED_TAB = { id: ID, url: 'https://www.linkedin.com/feed/', tab: { id: 7 } } as chrome.runtime.MessageSender

let data: Record<string, unknown>
let session: Record<string, unknown>
let onClicked: { addListener: ReturnType<typeof vi.fn> }
let sendMessage: ReturnType<typeof vi.fn>
let openSidePanel: ReturnType<typeof vi.fn>
let onMessageExternal: { addListener: ReturnType<typeof vi.fn> }

function area(target: Record<string, unknown>) {
  return {
    get: (keys: string | string[]) =>
      Promise.resolve(
        Object.fromEntries((Array.isArray(keys) ? keys : [keys]).filter((k) => k in target).map((k) => [k, structuredClone(target[k])])),
      ),
    set: (items: Record<string, unknown>) => {
      Object.assign(target, structuredClone(items))
      return Promise.resolve()
    },
  }
}

async function load(initial: Record<string, unknown> = {}, initialSession: Record<string, unknown> = {}) {
  data = { ...initial }
  session = structuredClone(initialSession)
  const event = { addListener: vi.fn() }
  onClicked = { addListener: vi.fn() }
  sendMessage = vi.fn(() => Promise.reject(new Error('Receiving end does not exist.')))
  openSidePanel = vi.fn(() => Promise.resolve())
  onMessageExternal = { addListener: vi.fn() }
  vi.stubGlobal('chrome', {
    runtime: { id: ID, sendMessage, onMessage: event, onMessageExternal, getManifest: () => ({ version: '1.2.3' }), onInstalled: event, onStartup: event },
    storage: { local: area(data), session: area(session) },
    permissions: { onRemoved: event, contains: () => Promise.resolve(true) },
    scripting: { getRegisteredContentScripts: () => Promise.resolve([]), registerContentScripts: () => Promise.resolve() },
    action: { setBadgeText: () => Promise.resolve(), onClicked },
    sidePanel: { open: openSidePanel },
  })
  vi.resetModules()
  return import('./background')
}

const post: CollectedPost = {
  key: 'post:urn:li:activity:7300000000000000001',
  kind: 'POST',
  url: 'https://www.linkedin.com/feed/update/urn:li:activity:7300000000000000001',
  linkSource: 'page-data',
  text: 'We are hiring. Role: Analyst.',
  cutOff: false,
  author: null,
  title: null,
  company: null,
  location: null,
  audience: 'UNKNOWN',
  collectedAt: Date.now(),
}
const report = { type: 'REPORT_POSTS', posts: [post], stats: emptyStats(), cardCount: 1 }

beforeEach(() => vi.unstubAllGlobals())

describe('the background', () => {
  it('adds a page with its title and no text, so that JobVault opens the page', async () => {
    const { handleMessage } = await load()
    await handleMessage({ type: 'ADD_PAGE', page: { url: 'https://careers.example.test/1', title: 'Analyst at Acme' } }, PANEL)
    expect(data.posts).toMatchObject([{ kind: 'PAGE', url: 'https://careers.example.test/1', title: 'Analyst at Acme', text: '' }])
  })

  it('adds a page again when the person asks for it after clearing the list', async () => {
    const { handleMessage } = await load()
    const add = { type: 'ADD_PAGE', page: { url: 'https://careers.example.test/1', title: 'Analyst' } }
    await handleMessage(add, PANEL)
    await handleMessage({ type: 'CLEAR_LIST' }, PANEL)
    await handleMessage(add, PANEL)
    expect(data.posts).toHaveLength(1)
  })

  it('takes posts from a tab only while scanning is on, and tells the tab to stop otherwise', async () => {
    const { handleMessage } = await load({ scanning: false })
    expect(await handleMessage(report, FEED_TAB)).toEqual({ ok: false, stop: true })
    expect(data.posts ?? []).toEqual([])
    data.scanning = true
    expect(await handleMessage(report, FEED_TAB)).toEqual({ ok: true })
    expect(data.posts).toHaveLength(1)
  })

  it('removes one post, and does not collect it again when it is scrolled past', async () => {
    const { handleMessage } = await load({ scanning: true })
    const other = { ...post, key: 'post:urn:li:activity:7300000000000000002' }
    await handleMessage({ ...report, posts: [post, other] }, FEED_TAB)
    expect(await handleMessage({ type: 'REMOVE_POST', key: post.key }, PANEL)).toEqual({ ok: true })
    expect(data.posts).toMatchObject([{ key: other.key }])
    await handleMessage(report, FEED_TAB)
    expect(data.posts).toMatchObject([{ key: other.key }])
  })

  it('counts the posts on a tab that are not listed because they were sent or removed before', async () => {
    const { handleMessage } = await load({ scanning: true, remembered: [post.key] })
    await handleMessage(report, FEED_TAB)
    await handleMessage(report, FEED_TAB)
    expect(data.posts).toEqual([])
    expect(await handleMessage({ type: 'GET_STATE', tabId: 7 }, PANEL)).toMatchObject({
      state: { scanReport: { cardCount: 1, known: [post] } },
    })
  })

  it('keeps known posts unique by key, newest copy first, at most 100 newest', async () => {
    const base = 1_700_000_000_000
    const keys = Array.from({ length: 105 }, (_, index) => `known:${index}`)
    const posts: CollectedPost[] = keys.map((key, index) => ({
      ...post,
      key,
      text: `copy ${index}`,
      collectedAt: base + index,
    }))
    posts.push({ ...post, key: 'known:50', text: 'newest copy', collectedAt: base + 1000 })
    const { handleMessage } = await load({ scanning: true, remembered: keys })

    await handleMessage({ ...report, posts, cardCount: posts.length }, FEED_TAB)

    const answer = (await handleMessage({ type: 'GET_STATE', tabId: 7 }, PANEL)) as {
      state: { scanReport: { known: CollectedPost[] } }
    }
    const known = answer.state.scanReport.known
    expect(known).toHaveLength(100)
    expect(known[0]).toMatchObject({ key: 'known:50', text: 'newest copy' })
    expect(known.map((item) => item.key)).toContain('known:5')
    expect(known.map((item) => item.key)).not.toContain('known:4')
    expect(new Set(known.map((item) => item.key)).size).toBe(100)
  })

  it('ignores an old-shaped report with string keys instead of failing', async () => {
    const oldReport = { cardCount: 3, stats: emptyStats(), known: [post.key] }
    const { handleMessage } = await load({ scanning: true }, { scanReports: { '7': oldReport } })

    expect(await handleMessage({ type: 'GET_STATE', tabId: 7 }, PANEL)).toMatchObject({
      ok: true,
      state: { scanReport: null },
    })
    expect(await handleMessage({ type: 'SHOW_AGAIN', tabId: 7 }, PANEL)).toEqual({ ok: true })
    expect(data.posts ?? []).toEqual([])
  })

  it('shows left-out posts again, empties the report, keeps them when reported again, and remembers them when removed', async () => {
    const { handleMessage } = await load({ scanning: true, remembered: [post.key] })
    await handleMessage(report, FEED_TAB)
    expect(data.posts).toEqual([])
    expect(await handleMessage({ type: 'GET_STATE', tabId: 7 }, PANEL)).toMatchObject({
      state: { scanReport: { known: [post] } },
    })

    const started = Date.now()
    expect(await handleMessage({ type: 'SHOW_AGAIN', tabId: 7 }, PANEL)).toEqual({ ok: true })
    expect(data.posts).toMatchObject([{ key: post.key }])
    expect((data.posts as CollectedPost[])[0]?.collectedAt).toBeGreaterThanOrEqual(started)
    expect(data.remembered).not.toContain(post.key)
    expect(await handleMessage({ type: 'GET_STATE', tabId: 7 }, PANEL)).toMatchObject({
      state: { scanReport: { known: [] } },
    })
    expect((session.scanReports as Record<string, unknown>)['7']).toMatchObject({ known: [] })

    await handleMessage(report, FEED_TAB)
    expect(data.posts).toMatchObject([{ key: post.key }])
    expect(await handleMessage({ type: 'GET_STATE', tabId: 7 }, PANEL)).toMatchObject({
      state: { scanReport: { known: [] } },
    })

    await handleMessage({ type: 'REMOVE_POST', key: post.key }, PANEL)
    expect(data.posts).toEqual([])
    expect(data.remembered).toContain(post.key)
    await handleMessage(report, FEED_TAB)
    expect(data.posts).toEqual([])
    expect(await handleMessage({ type: 'GET_STATE', tabId: 7 }, PANEL)).toMatchObject({
      state: { scanReport: { known: [post] } },
    })
  })

  it('merges posts from an iframe but keeps the tab’s own scan report', async () => {
    const { handleMessage } = await load({ scanning: true })
    await handleMessage(report, FEED_TAB)
    const fromFrame = {
      ...report,
      posts: [{ ...post, key: 'page:https://jobs.example.com/1', url: 'https://jobs.example.com/1' }],
      stats: { ...report.stats, seen: 9 },
      cardCount: 8,
    }
    expect(await handleMessage(fromFrame, { ...FEED_TAB, frameId: 3 })).toEqual({ ok: true })
    expect(data.posts).toMatchObject([
      { key: post.key, kind: 'POST' },
      { key: 'page:https://jobs.example.com/1', kind: 'POST' },
    ])
    expect(await handleMessage({ type: 'GET_STATE', tabId: 7 }, PANEL)).toMatchObject({
      state: { scanReport: { cardCount: 1, stats: report.stats } },
    })
  })

  it('keeps the website of a post without a link, and clears only the given posts', async () => {
    const { handleMessage } = await load({ scanning: true })
    const noLink = { ...post, key: 'text:abc', url: null, linkSource: 'none' }
    await handleMessage({ ...report, posts: [post, noLink] }, { ...FEED_TAB, url: 'https://www.reddit.com/r/jobs' })
    expect(data.posts).toEqual([post, { ...noLink, seenOn: 'www.reddit.com' }])
    expect(await handleMessage({ type: 'CLEAR_LIST', keys: [noLink.key] }, PANEL)).toEqual({ ok: true })
    expect(data.posts).toMatchObject([{ key: post.key }])
    expect(data.remembered).toEqual([noLink.key])
  })

  it('counts the hidden posts of an iframe, so that they can be shown again', async () => {
    const { handleMessage } = await load({ scanning: true })
    const framePost = { ...post, key: 'page:https://jobs.example.com/1', url: 'https://jobs.example.com/1' }
    const fromFrame = { ...report, posts: [framePost], stats: { ...report.stats, seen: 9 }, cardCount: 8 }
    await handleMessage(report, FEED_TAB)
    await handleMessage(fromFrame, { ...FEED_TAB, frameId: 3 })
    await handleMessage({ type: 'REMOVE_POST', key: framePost.key }, PANEL)
    await handleMessage(fromFrame, { ...FEED_TAB, frameId: 3 })
    expect(await handleMessage({ type: 'GET_STATE', tabId: 7 }, PANEL)).toMatchObject({
      state: { scanReport: { cardCount: 1, stats: report.stats, known: [{ key: framePost.key }] } },
    })
  })

  it('ends a sending state left behind when the browser stopped the extension', async () => {
    await load({ sendState: { status: 'sending', total: 12, done: 10 } })
    await vi.waitFor(() =>
      expect(data.sendState).toEqual({
        status: 'done',
        counts: { total: 12, sent: 10, refused: 0, failed: 2 },
        reason: 'Sending was interrupted. Send the rest again.',
      }),
    )
  })

  it('opens the side panel of the window whose icon was clicked, at once', async () => {
    await load()
    const listener = onClicked.addListener.mock.calls[0]?.[0] as (tab: { windowId: number }) => void
    listener({ windowId: 4 })
    // Not after waiting for anything: the browser allows it only directly after the click.
    expect(openSidePanel).toHaveBeenCalledExactlyOnceWith({ windowId: 4 })
    expect(sendMessage).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(sendMessage).toHaveBeenCalledExactlyOnceWith({ type: 'PANEL_SHOWN', windowId: 4 }))
  })

  it('tells a page of JobVault its version when asked, and answers nothing else', async () => {
    await load()
    const listener = onMessageExternal.addListener.mock.calls[0]?.[0] as (raw: unknown, sender: unknown, respond: (answer: unknown) => void) => void
    const respond = vi.fn()
    for (const raw of [null, 'GET_VERSION', { type: 'GET_STATE', tabId: null }, { type: 'SEND_POSTS', keys: [] }]) listener(raw, {}, respond)
    expect(respond).not.toHaveBeenCalled()
    listener({ type: 'GET_VERSION' }, {}, respond)
    expect(respond).toHaveBeenCalledExactlyOnceWith({ version: '1.2.3' })
  })
})
