import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest'
import type { PanelMessage, PanelState, StoredPost } from '../messages'
import type { ScanStats } from '../types'
import { Panel } from './panel'

const APP = 'http://localhost:5173'

const STATS: ScanStats = {
  seen: 5,
  hiring: 2,
  jobs: 1,
  cutOff: 1,
  links: { element: 2, comment: 0, address: 1, 'page-data': 0, none: 2 },
  audience: { PUBLIC: 1, LIMITED: 0, UNKNOWN: 4 },
  grew: [{ before: 80, after: 120 }],
}

function stored(overrides: Partial<StoredPost> & { key: string }): StoredPost {
  return {
    kind: 'POST',
    url: 'https://www.linkedin.com/feed/update/urn:li:activity:7300000000000003001',
    linkSource: 'element',
    text: "We're hiring React devs, 2+ years experience. Send your resume to jobs@acme.test",
    cutOff: false,
    author: 'Asha Rao',
    title: null,
    company: null,
    location: null,
    audience: 'PUBLIC',
    collectedAt: Date.now(),
    problem: null,
    ...overrides,
  }
}

const jobPost = stored({
  key: 'job:4012345678',
  kind: 'JOB',
  url: 'https://www.linkedin.com/jobs/view/4012345678/',
  text: '',
  author: null,
  title: 'React Developer',
  company: 'Acme',
  location: 'Bengaluru',
})

const feedPost = stored({ key: 'post:urn:li:activity:7300000000000003001' })

const pagePost = stored({
  key: 'page:https://example.test/careers/list',
  kind: 'PAGE',
  url: 'https://example.test/careers/list',
  linkSource: 'address',
  text: '',
  title: 'Careers at Example',
  author: null,
})

function knownPost(key: string): StoredPost {
  return stored({ key, text: `Left-out post ${key}`, collectedAt: Date.now() - 1000 })
}

type Session = 'ready' | 'signed-out' | 'no-key' | 'unreachable'

interface TestTab {
  id: number
  /** Missing for pages the extension may not see. */
  url?: string
  title?: string
}

interface Harness {
  state: PanelState
  messages: PanelMessage[]
  requestPermission: ReturnType<typeof vi.fn>
  createTab: ReturnType<typeof vi.fn>
  emitChange: (keys: string[], area?: string) => void
  /** The person goes to another tab, or to another page in the same tab. */
  showTab: (tab: TestTab) => void
  /** The browser finished loading the page in the current tab. */
  finishLoading: () => void
  clickIcon: (tab: TestTab) => void
  /** The background's message after a click: the browser has finished opening the panel. */
  panelShown: (windowId: number) => void
  setSession: (session: Session) => void
  onSend: ((message: Extract<PanelMessage, { type: 'SEND_POSTS' }>) => void) | null
}

function installHarness(options: {
  state?: Partial<PanelState>
  tab?: TestTab
  session?: Session
} = {}): Harness {
  const state: PanelState = {
    scanning: false,
    posts: [],
    sendState: { status: 'idle' },
    scanReport: null,
    ...options.state,
  }
  const listeners: ((changes: Record<string, chrome.storage.StorageChange>, area: string) => void)[] = []
  const activated: (() => void)[] = []
  const updated: ((tabId: number, change: { status?: string }, tab: { active: boolean }) => void)[] = []
  const clicked: ((tab: TestTab & { windowId: number }) => void)[] = []
  const received: ((message: unknown) => void)[] = []
  const event = <T,>(list: T[]) => ({
    addListener: (listener: T) => void list.push(listener),
    removeListener: (listener: T) => void list.splice(list.indexOf(listener), 1),
  })
  const messages: PanelMessage[] = []
  const requestPermission = vi.fn(() => Promise.resolve(true))
  const createTab = vi.fn(() => Promise.resolve({}))
  const harness: Harness = {
    state,
    messages,
    requestPermission,
    createTab,
    showTab: (next) => {
      tab = next
      for (const listener of activated) listener()
    },
    finishLoading: () => {
      for (const listener of updated) listener(tab.id, { status: 'complete' }, { active: true })
    },
    clickIcon: (next) => {
      tab = next
      for (const listener of clicked) listener({ ...next, windowId: 1 })
    },
    panelShown: (windowId) => {
      for (const listener of received) listener({ type: 'PANEL_SHOWN', windowId })
    },
    setSession: (next) => {
      session = next
    },
    emitChange: (keys, area = 'local') => {
      const changes: Record<string, chrome.storage.StorageChange> = {}
      for (const key of keys) changes[key] = {}
      for (const listener of listeners) listener(changes, area)
    },
    onSend: null,
  }
  let tab: TestTab = options.tab ?? { id: 1, url: 'https://www.linkedin.com/feed/foryou/', title: 'Feed | LinkedIn' }
  const respond = (raw: unknown): unknown => {
    const message = raw as PanelMessage
    messages.push(message)
    switch (message.type) {
      case 'GET_STATE':
        return { ok: true, state: structuredClone(state) }
      case 'SET_SCANNING':
        state.scanning = message.on
        return { ok: true }
      case 'SEND_POSTS':
        if (harness.onSend) harness.onSend(message)
        else state.posts = state.posts.filter((post) => !message.keys.includes(post.key))
        return { ok: true }
      case 'REMOVE_POST':
        state.posts = state.posts.filter((post) => post.key !== message.key)
        return { ok: true }
      case 'CLEAR_LIST':
        state.posts = []
        return { ok: true }
      case 'ADD_PAGE':
        state.posts = [
          stored({
            key: `page:${message.page.url}`,
            kind: 'PAGE',
            url: message.page.url,
            linkSource: 'address',
            text: '',
            title: message.page.title,
            author: null,
            collectedAt: Date.now() + 1,
          }),
          ...state.posts,
        ]
        return { ok: true }
      case 'SHOW_AGAIN':
        if (state.scanReport) {
          const restored = state.scanReport.known.map((post) => ({
            ...post,
            collectedAt: Date.now(),
            problem: null,
          }))
          state.posts = [...restored, ...state.posts]
          state.scanReport = { ...state.scanReport, known: [] }
        }
        return { ok: true }
      default:
        return { ok: true }
    }
  }
  const chromeFake = {
    runtime: {
      sendMessage: vi.fn((raw: unknown) => Promise.resolve(respond(raw))),
      onMessage: event(received),
      getURL: () => 'chrome-extension://dkbeagedmaoafbmjlfebanbjnopghmdc/',
    },
    tabs: {
      query: vi.fn(() => Promise.resolve([{ ...tab, windowId: 1 }])),
      onActivated: event(activated),
      onUpdated: event(updated),
      create: createTab,
    },
    action: { onClicked: event(clicked) },
    permissions: {
      request: requestPermission,
    },
    storage: {
      onChanged: {
        addListener: (listener: (changes: Record<string, chrome.storage.StorageChange>, area: string) => void) => {
          listeners.push(listener)
        },
        removeListener: (listener: (changes: Record<string, chrome.storage.StorageChange>, area: string) => void) => {
          const index = listeners.indexOf(listener)
          if (index >= 0) listeners.splice(index, 1)
        },
      },
    },
  }
  ;(globalThis as unknown as { chrome: unknown }).chrome = chromeFake

  let session = options.session ?? 'ready'
  const jsonResponse = (body: unknown, status = 200): Response =>
    ({
      ok: status >= 200 && status < 300,
      status,
      json: () => Promise.resolve(body),
    }) as unknown as Response
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url === `${APP}/api/auth/me`) {
        if (session === 'unreachable') return Promise.reject(new TypeError('Failed to fetch'))
        if (session === 'signed-out') return Promise.resolve(jsonResponse({}, 401))
        return Promise.resolve(jsonResponse({ success: true, data: { user: { id: 'u1' } } }))
      }
      if (url === `${APP}/api/ai-key`) {
        if (session === 'no-key') {
          return Promise.resolve(jsonResponse({ success: true, data: { available: true, key: null } }))
        }
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: { available: true, key: { lastFour: '1a2b', status: 'ACTIVE', savedAt: '2026-12-24T00:00:00.000Z' } },
          }),
        )
      }
      return Promise.reject(new Error(`Unexpected fetch ${url}`))
    }),
  )
  return harness
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Panel', () => {
  it('lists the collected posts newest first with real checkboxes, nothing ticked at first', async () => {
    installHarness({
      state: { posts: [jobPost, feedPost, pagePost] },
      tab: { id: 1, url: 'https://example.test/page', title: 'Example page' },
    })
    const user = userEvent.setup()
    render(<Panel />)
    expect(await screen.findByText('3 collected')).toBeInTheDocument()
    const checkboxes = screen.getAllByRole('checkbox')
    expect(checkboxes).toHaveLength(3)
    expect(screen.getByRole('button', { name: 'Start scan' })).toBeInTheDocument()
    for (const checkbox of checkboxes) expect(checkbox).not.toBeChecked()

    const jobBox = screen.getByRole('checkbox', { name: /React Developer · Acme · Bengaluru/ })
    const feedBox = screen.getByRole('checkbox', { name: /We're hiring React devs/ })
    const pageBox = screen.getByRole('checkbox', { name: /Careers at Example/ })
    expect(jobBox).toBeInTheDocument()
    expect(screen.getByText('Post by Asha Rao')).toBeInTheDocument()
    expect(screen.getByText('Page on example.test')).toBeInTheDocument()
    expect(pageBox).toBeInTheDocument()

    await user.click(feedBox)
    expect(feedBox).toBeChecked()
    expect(await screen.findByRole('button', { name: 'Send 1 to JobVault' })).toBeEnabled()
    await user.click(jobBox)
    expect(await screen.findByRole('button', { name: 'Send 2 to JobVault' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Select all' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Clear list' })).toBeEnabled()
  })

  it('sends ticked keys, supports Select all and Clear list', async () => {
    const harness = installHarness({ state: { posts: [jobPost, feedPost] } })
    const user = userEvent.setup()
    render(<Panel />)
    await screen.findByText('2 collected')
    await user.click(screen.getByRole('checkbox', { name: /React Developer/ }))
    await user.click(await screen.findByRole('button', { name: 'Send 1 to JobVault' }))
    expect(harness.messages).toContainEqual({ type: 'SEND_POSTS', keys: [jobPost.key] })
    expect(await screen.findByText('1 collected')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Select all' }))
    expect(screen.getByRole('checkbox', { name: /We're hiring/ })).toBeChecked()
    expect(screen.getByRole('button', { name: 'Send 1 to JobVault' })).toBeEnabled()
    await user.click(screen.getByRole('button', { name: 'Select all' }))
    expect(screen.getByRole('checkbox', { name: /We're hiring/ })).not.toBeChecked()

    await user.click(screen.getByRole('button', { name: 'Clear list' }))
    expect(harness.messages).toContainEqual({ type: 'CLEAR_LIST' })
    expect(await screen.findByText('0 collected')).toBeInTheDocument()
    expect(screen.getByText(/No posts yet/)).toBeInTheDocument()
  })

  it('filters by website with named buttons, and ticks, sends and clears only what is shown', async () => {
    const naukri = (id: number) =>
      stored({ key: `page:https://www.naukri.com/${id}`, kind: 'JOB', url: `https://www.naukri.com/${id}`, title: `Java Developer ${id}` })
    const harness = installHarness({ state: { posts: [naukri(1), naukri(2), feedPost, pagePost] } })
    const user = userEvent.setup()
    render(<Panel />)
    const group = await screen.findByRole('group', { name: 'Website' })
    const names = () => within(group).getAllByRole('button').map((button) => button.textContent)
    expect(names()).toEqual(['All', 'LinkedIn (1)', 'Naukri (2)', 'example.test (1)'])
    expect(within(group).getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true')

    await user.click(screen.getByRole('button', { name: 'Select all' }))
    expect(screen.getByRole('button', { name: 'Send 4 to JobVault' })).toBeEnabled()
    await user.click(within(group).getByRole('button', { name: 'Naukri (2)' }))
    expect(within(group).getByRole('button', { name: 'Naukri (2)' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(group).getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getAllByRole('checkbox')).toHaveLength(2)

    await user.click(screen.getByRole('button', { name: 'Send 2 to JobVault' }))
    expect(harness.messages).toContainEqual({ type: 'SEND_POSTS', keys: [naukri(1).key, naukri(2).key] })
    // Its posts are gone, and so is its button: everything that is left is shown.
    await waitFor(() => expect(names()).toEqual(['All', 'LinkedIn (1)', 'example.test (1)']))
    expect(screen.getAllByRole('checkbox')).toHaveLength(2)

    await user.click(within(group).getByRole('button', { name: 'LinkedIn (1)' }))
    await user.click(screen.getByRole('button', { name: 'Clear shown' }))
    expect(harness.messages).toContainEqual({ type: 'CLEAR_LIST', keys: [feedPost.key] })
  })

  it('filters by role together with the website, and counts each with the other applied', async () => {
    const job = (id: number, site: string, title: string) =>
      stored({ key: `page:https://${site}/${id}`, kind: 'JOB', url: `https://${site}/${id}`, title, company: null, location: null })
    installHarness({
      state: {
        posts: [job(1, 'www.naukri.com', 'Java Developer'), job(2, 'www.naukri.com', 'AI Engineer'), job(3, 'unstop.com', 'AI Intern')],
      },
    })
    const user = userEvent.setup()
    render(<Panel />)
    const role = await screen.findByRole('group', { name: 'Role' })
    const website = screen.getByRole('group', { name: 'Website' })
    const names = (group: HTMLElement) => within(group).getAllByRole('button').map((button) => button.textContent)
    expect(names(role)).toEqual(['All', 'Software Developer (1)', 'AI/ML (2)'])

    await user.click(within(role).getByRole('button', { name: 'AI/ML (2)' }))
    expect(screen.getAllByRole('checkbox')).toHaveLength(2)
    expect(names(website)).toEqual(['All', 'Naukri (1)', 'Unstop (1)'])
    await user.click(within(website).getByRole('button', { name: 'Unstop (1)' }))
    expect(screen.getAllByRole('checkbox')).toHaveLength(1)
    expect(names(role)).toEqual(['All', 'Software Developer (0)', 'AI/ML (1)'])

    await user.click(within(role).getByRole('button', { name: 'AI/ML (1)' }))
    await user.click(within(role).getByRole('button', { name: 'Software Developer (0)' }))
    expect(screen.getByText('No posts for this website and role.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Clear shown' })).toBeDisabled()
  })

  it('keeps refused posts ticked with their sentence', async () => {
    const harness = installHarness({ state: { posts: [jobPost, feedPost] } })
    harness.onSend = () => {
      harness.state.posts = [
        { ...feedPost, problem: 'Daily limit reached. Try again tomorrow.' },
      ]
    }
    const user = userEvent.setup()
    render(<Panel />)
    await screen.findByText('2 collected')
    await user.click(screen.getByRole('checkbox', { name: /React Developer/ }))
    await user.click(screen.getByRole('checkbox', { name: /We're hiring/ }))
    await user.click(await screen.findByRole('button', { name: 'Send 2 to JobVault' }))
    expect(await screen.findByText('Daily limit reached. Try again tomorrow.')).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: /We're hiring/ })).toBeChecked()
    expect(screen.getByRole('button', { name: 'Send 1 to JobVault' })).toBeEnabled()
  })

  it('shows a signed-out sentence with a Sign in button and disables sending', async () => {
    installHarness({ session: 'signed-out', state: { posts: [jobPost] } })
    const user = userEvent.setup()
    render(<Panel />)
    expect(await screen.findByText(/not signed in/i)).toBeInTheDocument()
    const sendButton = screen.getByRole('button', { name: 'Send 0 to JobVault' })
    expect(sendButton).toBeDisabled()
    await user.click(screen.getByRole('checkbox', { name: /React Developer/ }))
    expect(screen.getByRole('button', { name: 'Send 1 to JobVault' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    const chromeFake = (globalThis as unknown as { chrome: { tabs: { create: ReturnType<typeof vi.fn> } } }).chrome
    expect(chromeFake.tabs.create).toHaveBeenCalledWith({ url: `${APP}/login` })
  })

  it('links to Profile when no Gemini key is saved and disables sending', async () => {
    installHarness({ session: 'no-key', state: { posts: [jobPost] } })
    const user = userEvent.setup()
    render(<Panel />)
    expect(await screen.findByText(/No Gemini key/)).toBeInTheDocument()
    const profile = screen.getByRole('link', { name: /Profile/ })
    expect(profile).toHaveAttribute('href', `${APP}/profile`)
    await user.click(screen.getByRole('checkbox', { name: /React Developer/ }))
    expect(screen.getByRole('button', { name: 'Send 1 to JobVault' })).toBeDisabled()
  })

  it('says JobVault could not be reached and disables sending', async () => {
    installHarness({ session: 'unreachable', state: { posts: [jobPost] } })
    const user = userEvent.setup()
    render(<Panel />)
    expect(await screen.findByText('JobVault could not be reached.')).toBeInTheDocument()
    await user.click(screen.getByRole('checkbox', { name: /React Developer/ }))
    expect(screen.getByRole('button', { name: 'Send 1 to JobVault' })).toBeDisabled()
  })

  it('removes one post from the list and leaves the others, and their ticks, alone', async () => {
    const harness = installHarness({ state: { posts: [jobPost, feedPost] } })
    const user = userEvent.setup()
    render(<Panel />)
    const feedBox = await screen.findByRole('checkbox', { name: /We're hiring React devs/ })
    await user.click(feedBox)
    await user.click(screen.getByRole('button', { name: /^Remove React Developer · Acme/ }))
    expect(await screen.findByText('1 collected')).toBeInTheDocument()
    expect(harness.messages).toContainEqual({ type: 'REMOVE_POST', key: jobPost.key })
    expect(screen.queryByText(/React Developer · Acme/)).not.toBeInTheDocument()
    expect(feedBox).toBeChecked()

    await user.click(screen.getByRole('button', { name: /^Remove/ }))
    expect(await screen.findByText('0 collected')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Send 0 to JobVault' })).toBeDisabled()
  })

  it('shows the whole text of a post with Read more, without ticking it', async () => {
    const text = `We're hiring React devs.\nExperience: 2-4 years\n${'You will build features with the team. '.repeat(5)}\nDrop your CV - hr@example.test`
    installHarness({ state: { posts: [stored({ key: 'post:urn:li:activity:7300000000000003009', text })] } })
    const user = userEvent.setup()
    render(<Panel />)
    const more = await screen.findByRole('button', { name: /^Read more/ })
    expect(more).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText(/hr@example\.test/)).not.toBeInTheDocument()

    await user.click(more)
    const whole = screen.getByText(/hr@example\.test/)
    expect(whole.textContent).toBe(text)
    expect(screen.getByRole('checkbox')).not.toBeChecked()

    const less = screen.getByRole('button', { name: /^Read less/ })
    expect(less).toHaveAttribute('aria-expanded', 'true')
    await user.click(less)
    expect(screen.queryByText(/hr@example\.test/)).not.toBeInTheDocument()
  })

  it('offers Read more only where there is more to read, and says when the text is cut off', async () => {
    installHarness({
      state: {
        posts: [
          jobPost,
          pagePost,
          stored({ key: 'post:urn:li:activity:7300000000000003010', text: 'Short: we are hiring.' }),
          { ...jobPost, key: 'job:77', title: 'Data Analyst', text: 'You will build reports…', cutOff: true },
        ],
      },
    })
    const user = userEvent.setup()
    render(<Panel />)
    expect(await screen.findByText('4 collected')).toBeInTheDocument()
    const more = screen.getAllByRole('button', { name: /^Read more/ })
    expect(more).toHaveLength(1)
    await user.click(more[0] as HTMLElement)
    expect(screen.getByText('You will build reports…')).toBeInTheDocument()
    expect(screen.getByText('The text may be incomplete.')).toBeInTheDocument()
  })

  it('says how many posts here are not listed because they were sent or removed before, and shows them again', async () => {
    const harness = installHarness({
      state: { scanning: true, posts: [], scanReport: { cardCount: 9, stats: STATS, known: [knownPost('a'), knownPost('b')] } },
    })
    const user = userEvent.setup()
    render(<Panel />)
    expect(await screen.findByText('2 posts here are not listed, because you sent or removed them before.')).toBeInTheDocument()
    const show = screen.getByRole('button', { name: 'Show them' })
    expect(show).toBeEnabled()
    await user.click(show)
    expect(harness.messages).toContainEqual({ type: 'SHOW_AGAIN', tabId: 1 })
    expect(await screen.findByText('2 collected')).toBeInTheDocument()
    expect(screen.queryByText(/posts here are not listed/)).not.toBeInTheDocument()
  })

  it('offers Show it for one left-out post, disables it while running and shows the error when it fails', async () => {
    installHarness({
      state: { scanning: true, posts: [], scanReport: { cardCount: 1, stats: STATS, known: [knownPost('a')] } },
    })
    const user = userEvent.setup()
    render(<Panel />)
    expect(await screen.findByText('1 post here is not listed, because you sent or removed it before.')).toBeInTheDocument()
    const button = screen.getByRole('button', { name: 'Show it' })
    const sendMessage = (
      globalThis as unknown as { chrome: { runtime: { sendMessage: Mock<(raw: unknown) => Promise<unknown>> } } }
    ).chrome.runtime.sendMessage

    let finish: (value: unknown) => void = () => undefined
    sendMessage.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve
        }),
    )
    await user.click(button)
    await waitFor(() => expect(button).toBeDisabled())
    finish({ ok: true })
    await waitFor(() => expect(button).toBeEnabled())

    sendMessage.mockImplementationOnce(() => Promise.reject(new Error('down')))
    await user.click(button)
    expect(await screen.findByText('Could not reach the extension background.')).toBeInTheDocument()
    await waitFor(() => expect(button).toBeEnabled())
  })

  it('ignores an old-shaped scan report instead of failing', async () => {
    installHarness({
      state: {
        scanning: true,
        posts: [],
        scanReport: { cardCount: 2, stats: STATS, known: ['a', 'b'] as unknown as StoredPost[] },
      },
    })
    render(<Panel />)
    expect(await screen.findByText('0 collected')).toBeInTheDocument()
    expect(screen.queryByText(/not listed/)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Show/ })).not.toBeInTheDocument()
  })

  it('cannot remove a post while posts are being sent', async () => {
    installHarness({ state: { posts: [jobPost], sendState: { status: 'sending', total: 1, done: 0 } } })
    render(<Panel />)
    expect(await screen.findByRole('button', { name: /^Remove/ })).toBeDisabled()
  })

  it('starts and stops scanning with one button', async () => {
    const harness = installHarness({ state: { scanning: false, posts: [] } })
    const user = userEvent.setup()
    render(<Panel />)
    expect(await screen.findByText('No posts yet. Press Start scan, then browse LinkedIn, job sites or company career pages.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Start scan' }))
    const stop = await screen.findByRole('button', { name: 'Stop scan' })
    expect(harness.messages).toContainEqual({ type: 'SET_SCANNING', on: true })
    expect(screen.getByText('Scanning. Jobs you come across appear here.')).toBeInTheDocument()

    await user.click(stop)
    expect(await screen.findByRole('button', { name: 'Start scan' })).toBeInTheDocument()
    expect(harness.messages).toContainEqual({ type: 'SET_SCANNING', on: false })
  })

  it('asks for both website host permissions and says so when the browser blocks them', async () => {
    const harness = installHarness({ state: { scanning: false, posts: [] } })
    harness.requestPermission.mockResolvedValue(false)
    const user = userEvent.setup()
    render(<Panel />)
    await user.click(await screen.findByRole('button', { name: 'Start scan' }))
    expect(harness.requestPermission).toHaveBeenCalledWith({ origins: ['https://*/*', 'http://*/*'] })
    expect(await screen.findByText('The browser did not grant access to websites.')).toBeInTheDocument()
    expect(harness.messages).not.toContainEqual({ type: 'SET_SCANNING', on: true })
  })

  it('offers Add this page on other http(s) pages, not on LinkedIn or JobVault', async () => {
    installHarness({
      tab: { id: 2, url: 'https://example.test/careers/list', title: 'Careers at Example' },
      state: { posts: [jobPost] },
    })
    const user = userEvent.setup()
    const first = render(<Panel />)
    const chromeFake = (globalThis as unknown as { chrome: { runtime: { sendMessage: ReturnType<typeof vi.fn> } } }).chrome
    await user.click(await screen.findByRole('button', { name: 'Add this page' }))
    expect(chromeFake.runtime.sendMessage).toHaveBeenCalledWith({
      type: 'ADD_PAGE',
      page: { url: 'https://example.test/careers/list', title: 'Careers at Example' },
    })
    expect(await screen.findByText('2 collected')).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: /Careers at Example/ })).toBeInTheDocument()
    first.unmount()

    installHarness({ tab: { id: 1, url: 'https://www.linkedin.com/feed/', title: 'Feed' } })
    const second = render(<Panel />)
    await screen.findByText('0 collected')
    expect(screen.queryByRole('button', { name: 'Add this page' })).not.toBeInTheDocument()
    second.unmount()

    installHarness({ tab: { id: 3, url: `${APP}/pending`, title: 'Pending posts' } })
    render(<Panel />)
    await screen.findByText('0 collected')
    expect(screen.queryByRole('button', { name: 'Add this page' })).not.toBeInTheDocument()
  })

  it('shows the zero-cards sentence, the closed scan report and copies numbers only', async () => {
    installHarness({
      state: { scanning: true, scanReport: { cardCount: 0, stats: STATS, known: [] }, posts: [feedPost] },
    })
    const writeText = vi.fn<(text: string) => Promise<void>>(() => Promise.resolve())
    const user = userEvent.setup()
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    render(<Panel />)
    expect(await screen.findByText('Scanning, but no posts recognised on this page')).toBeInTheDocument()
    const details = document.querySelector('details')
    expect(details).not.toBeNull()
    expect(details?.open).toBe(false)
    const summary = screen.getByText('Scan report')
    expect(summary).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Copy report' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1))
    const copied = writeText.mock.calls[0]?.[0] as string
    expect(copied).toContain('Posts seen: 5')
    expect(copied).toContain('Hiring posts: 2')
    expect(copied).toContain('element: 2')
    expect(copied).toContain('UNKNOWN: 4')
    expect(copied).not.toContain('We\'re hiring')
    expect(copied).not.toContain('Asha Rao')
  })

  it('opens Pending posts and shows progress and the finished state after reopening', async () => {
    const harness = installHarness({
      state: {
        scanning: true,
        posts: [jobPost],
        sendState: { status: 'sending', total: 12, done: 3 },
      },
    })
    const user = userEvent.setup()
    const { unmount } = render(<Panel />)
    expect(await screen.findByText('Sending 3 of 12…')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Clear list' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Open Pending posts' }))
    expect(harness.createTab).toHaveBeenCalledWith({ url: `${APP}/pending` })
    unmount()

    harness.state.sendState = {
      status: 'done',
      counts: { total: 12, sent: 10, refused: 1, failed: 1 },
      reason: null,
    }
    render(<Panel />)
    expect(await screen.findByText('Sent 10. 1 refused. 1 not sent.')).toBeInTheDocument()
    expect(screen.getByText('1 collected')).toBeInTheDocument()
  })

  it('shows a stopped reason and updates when storage changes', async () => {
    const harness = installHarness({
      state: {
        scanning: true,
        posts: [jobPost],
        sendState: {
          status: 'done',
          counts: { total: 1, sent: 0, refused: 0, failed: 1 },
          reason: 'Sign in to JobVault to send posts.',
        },
      },
    })
    render(<Panel />)
    expect(await screen.findByText('Sent 0. 1 not sent. Sign in to JobVault to send posts.')).toBeInTheDocument()
    harness.state.posts = [jobPost, feedPost]
    harness.emitChange(['posts'])
    expect(await screen.findByText('2 collected')).toBeInTheDocument()
  })

  describe('while it stays open', () => {
    const LINKEDIN: TestTab = { id: 1, url: 'https://www.linkedin.com/feed/', title: 'Feed' }

    it('follows the person to another tab', async () => {
      const harness = installHarness({ tab: LINKEDIN })
      render(<Panel />)
      await screen.findByText('0 collected')
      harness.state.scanReport = { cardCount: 3, stats: STATS, known: [knownPost('a')] }
      act(() => harness.showTab({ ...LINKEDIN, id: 9 }))
      expect(await screen.findByText(/1 post here is not listed/)).toBeInTheDocument()
      expect(harness.messages.at(-1)).toEqual({ type: 'GET_STATE', tabId: 9 })
    })

    it('shows new scan numbers although no post was added', async () => {
      const harness = installHarness({ tab: LINKEDIN, state: { scanning: true } })
      render(<Panel />)
      await screen.findByText('0 collected')
      harness.state.scanReport = { cardCount: 3, stats: STATS, known: [knownPost('a'), knownPost('b')] }
      act(() => harness.emitChange(['scanReports'], 'session'))
      expect(await screen.findByText(/2 posts here are not listed/)).toBeInTheDocument()
    })

    it('notices that the person signed in', async () => {
      const harness = installHarness({ session: 'signed-out', state: { posts: [jobPost] } })
      const user = userEvent.setup()
      render(<Panel />)
      await screen.findByText(/not signed in/i)
      await user.click(screen.getByRole('checkbox'))
      harness.setSession('ready')
      act(() => harness.finishLoading())
      await waitFor(() => expect(screen.queryByText(/not signed in/i)).not.toBeInTheDocument())
      expect(screen.getByRole('button', { name: 'Send 1 to JobVault' })).toBeEnabled()
    })

    it('notices after sending that the person was signed out', async () => {
      const harness = installHarness({ state: { posts: [jobPost] } })
      const user = userEvent.setup()
      render(<Panel />)
      await user.click(await screen.findByRole('checkbox'))
      harness.setSession('signed-out')
      await user.click(await screen.findByRole('button', { name: 'Send 1 to JobVault' }))
      expect(await screen.findByText(/not signed in/i)).toBeInTheDocument()
    })

    it('shows no Add this page button or icon hint when the tab address is unknown', async () => {
      installHarness({ tab: { id: 2 } })
      render(<Panel />)
      expect(await screen.findByText('0 collected')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Add this page' })).not.toBeInTheDocument()
      expect(screen.queryByText(/JobVault icon/)).not.toBeInTheDocument()
    })

    it('closes when the icon is clicked on a tab whose address is unknown, after PANEL_SHOWN', async () => {
      const close = vi.spyOn(window, 'close').mockImplementation(() => undefined)
      const harness = installHarness({ tab: { id: 2 } })
      render(<Panel />)
      await screen.findByText('0 collected')
      const before = harness.messages.length
      act(() => harness.clickIcon({ id: 2 }))
      expect(harness.messages).toHaveLength(before)
      expect(close).not.toHaveBeenCalled()
      act(() => harness.panelShown(1))
      expect(close).toHaveBeenCalledOnce()
      close.mockRestore()
    })

    it('closes when the icon is clicked again', async () => {
      const close = vi.spyOn(window, 'close').mockImplementation(() => undefined)
      const harness = installHarness({ tab: LINKEDIN })
      render(<Panel />)
      await screen.findByText('0 collected')
      // Sent when the panel was opened. It must not close it.
      act(() => harness.panelShown(1))
      expect(close).not.toHaveBeenCalled()

      act(() => harness.clickIcon(LINKEDIN))
      // The browser ignores a close that meets the background's request to open the panel.
      expect(close).not.toHaveBeenCalled()
      act(() => harness.panelShown(2))
      expect(close).not.toHaveBeenCalled()
      act(() => harness.panelShown(1))
      expect(close).toHaveBeenCalledOnce()
      close.mockRestore()
    })
  })

  it('names the website on anything not from LinkedIn, dropping www, and shows a page heading as its title only', async () => {
    installHarness({
      state: {
        posts: [
          stored({
            key: 'page:https://www.naukri.com/job/1',
            kind: 'JOB',
            url: 'https://www.naukri.com/job/1',
            author: null,
            title: 'Data Analyst',
            company: 'Acme',
            location: 'Pune',
            text: 'Job text',
          }),
          stored({
            key: 'page:https://x.com/asha/status/1',
            url: 'https://x.com/asha/status/1',
            author: 'Asha',
            text: 'We are hiring designers.',
          }),
          stored({
            key: 'page:https://x.com/someone/status/2',
            url: 'https://x.com/someone/status/2',
            author: null,
            text: 'We are hiring writers.',
          }),
          stored({
            key: 'text:abc123',
            url: null,
            linkSource: 'none',
            author: null,
            text: 'We are hiring editors.',
          }),
          stored({
            key: 'page:https://www.example.com/careers',
            kind: 'PAGE',
            url: 'https://www.example.com/careers',
            linkSource: 'address',
            author: null,
            title: 'Careers at Example',
            text: '',
          }),
          jobPost,
          feedPost,
        ],
      },
      tab: { id: 1, url: 'https://example.test/page', title: 'Example page' },
    })
    render(<Panel />)
    expect(await screen.findByText('Job on naukri.com')).toBeInTheDocument()
    expect(screen.getByText('Data Analyst · Acme · Pune')).toBeInTheDocument()
    expect(screen.getByText('Post by Asha on x.com')).toBeInTheDocument()
    expect(screen.getByText('Post on x.com')).toBeInTheDocument()
    expect(screen.getByText('Post')).toBeInTheDocument()
    expect(screen.getByText('Page on example.com')).toBeInTheDocument()
    expect(screen.getByText('Careers at Example')).toBeInTheDocument()
    expect(screen.queryByText(/Careers at Example ·/)).not.toBeInTheDocument()
    expect(screen.getByText('Job')).toBeInTheDocument()
    expect(screen.getByText('Post by Asha Rao')).toBeInTheDocument()
  })

  it('shows a post once, also when all of it is shown, and links to it', async () => {
    const text = `We are hiring. ${'A long story about the team. '.repeat(20)} The end.`
    installHarness({ state: { posts: [{ ...feedPost, text }] } })
    const user = userEvent.setup()
    render(<Panel />)
    await user.click(await screen.findByRole('button', { name: /^Read more/ }))
    expect(screen.getAllByText(/We are hiring\./)).toHaveLength(1)
    const link = screen.getByRole('link', { name: /^Open post/ })
    expect(link).toHaveAttribute('href', feedPost.url)
    expect(link).toHaveAttribute('target', '_blank')
  })
})
