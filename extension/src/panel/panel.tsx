import { useCallback, useEffect, useRef, useState } from 'react'
import { WEB_HOST_PERMISSIONS } from '../manifest'
import { isPanelShown, isScanReport, isSendState, type PanelMessage, type PanelState, type SendState } from '../messages'
import type { ScanStats } from '../types'
import { FilterButtons } from './filter-buttons'
import { PostRow } from './post-row'
import { useFilters } from './use-filters'

const APP_URL = __JOBVAULT_URL__

type SessionState = 'checking' | 'ready' | 'signed-out' | 'no-key' | 'unreachable'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readStateResponse(raw: unknown): PanelState | null {
  if (!isRecord(raw) || raw.ok !== true || !isRecord(raw.state)) return null
  const state = raw.state
  if (typeof state.scanning !== 'boolean') return null
  if (!Array.isArray(state.posts) || !isSendState(state.sendState)) return null
  const scanReport = state.scanReport === null ? null : isScanReport(state.scanReport) ? state.scanReport : null
  return { ...state, scanReport } as unknown as PanelState
}

function isAiKeyState(raw: unknown): boolean {
  if (!isRecord(raw) || raw.success !== true || !isRecord(raw.data)) return false
  if (typeof raw.data.available !== 'boolean') return false
  if (raw.data.key === null) return false
  if (!isRecord(raw.data.key) || typeof raw.data.key.status !== 'string') return false
  return raw.data.available && raw.data.key.status === 'ACTIVE'
}

async function checkSession(): Promise<SessionState> {
  try {
    const me = await fetch(`${APP_URL}/api/auth/me`, { credentials: 'include' })
    if (me.status === 401) return 'signed-out'
    if (!me.ok) return 'unreachable'
    const keyResponse = await fetch(`${APP_URL}/api/ai-key`, { credentials: 'include' })
    if (keyResponse.status === 401) return 'signed-out'
    if (!keyResponse.ok) return 'unreachable'
    const body: unknown = await keyResponse.json()
    return isAiKeyState(body) ? 'ready' : 'no-key'
  } catch {
    return 'unreachable'
  }
}

function sendSummary(state: SendState): string | null {
  if (state.status !== 'done') return null
  const { total, sent, refused, failed } = state.counts
  if (total === 0) return null
  const parts = [`Sent ${sent}.`]
  if (refused > 0) parts.push(`${refused} refused.`)
  if (failed > 0) parts.push(`${failed} not sent.`)
  if (state.reason) parts.push(state.reason)
  return parts.join(' ')
}

function scanReportText(stats: ScanStats, cardCount: number): string {
  const links = Object.entries(stats.links)
    .map(([source, count]) => `${source}: ${count}`)
    .join(', ')
  const audience = Object.entries(stats.audience)
    .map(([level, count]) => `${level}: ${count}`)
    .join(', ')
  const grew = stats.grew.length > 0 ? stats.grew.map((entry) => `${entry.before} -> ${entry.after}`).join(', ') : 'none'
  return [
    `Cards on page: ${cardCount}`,
    `Posts seen: ${stats.seen}`,
    `Hiring posts: ${stats.hiring}`,
    `Jobs: ${stats.jobs}`,
    `Cut off: ${stats.cutOff}`,
    `Links: ${links}`,
    `Audience: ${audience}`,
    `Grew: ${grew}`,
  ].join('\n')
}

export function Panel() {
  const [tab, setTab] = useState<chrome.tabs.Tab | null>(null)
  const [state, setState] = useState<PanelState | null>(null)
  const [session, setSession] = useState<SessionState>('checking')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [copyStatus, setCopyStatus] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [showingAgain, setShowingAgain] = useState(false)
  /** The latest tab and session, for the listeners below. */
  const tabRef = useRef<chrome.tabs.Tab | null>(null)
  const sessionRef = useRef<SessionState>('checking')

  const applyState = useCallback((next: PanelState) => {
    setState(next)
    setSelected((previous) => {
      const keys = new Set(next.posts.map((post) => post.key))
      const kept = [...previous].filter((key) => keys.has(key))
      return kept.length === previous.size ? previous : new Set(kept)
    })
  }, [])

  const loadState = useCallback(async () => {
    const message: PanelMessage = { type: 'GET_STATE', tabId: tabRef.current?.id ?? null }
    try {
      const response: unknown = await chrome.runtime.sendMessage(message)
      const next = readStateResponse(response)
      if (next) applyState(next)
    } catch {
      setActionError('Could not reach the extension background.')
    }
  }, [applyState])

  const refreshSession = useCallback(async () => {
    sessionRef.current = await checkSession()
    setSession(sessionRef.current)
  }, [])

  // The panel stays open while the person goes to other tabs and pages, and signs in.
  useEffect(() => {
    let closing = false
    const refresh = async () => {
      try {
        const [active] = await chrome.tabs.query({ active: true, currentWindow: true })
        tabRef.current = active ?? null
        setTab(tabRef.current)
      } catch {
        setActionError('Could not read the current tab.')
      }
      await loadState()
      if (sessionRef.current !== 'ready') await refreshSession()
    }
    const onActivated = () => void refresh()
    const onUpdated = (_tabId: number, change: chrome.tabs.OnUpdatedInfo, updated: chrome.tabs.Tab) => {
      if (updated.active && change.status) void refresh()
    }
    const onIconClicked = (clicked: chrome.tabs.Tab) => {
      const shown = tabRef.current
      if (!shown || clicked.windowId !== shown.windowId) return
      closing = true
    }
    // The background asks for the panel at every click. The browser ignores a close that meets that request, and
    // every later one, so this waits until it is done.
    const onMessage = (raw: unknown) => {
      const windowId = tabRef.current?.windowId
      if (closing && windowId !== undefined && isPanelShown(raw, windowId)) window.close()
    }
    const onChanged = (changes: Record<string, chrome.storage.StorageChange>, areaName: string) => {
      const watched = areaName === 'local' ? ['posts', 'sendState', 'scanning', 'problems'] : areaName === 'session' ? ['scanReports'] : []
      if (watched.some((key) => key in changes)) void loadState()
    }
    void refresh()
    chrome.tabs.onActivated.addListener(onActivated)
    chrome.tabs.onUpdated.addListener(onUpdated)
    chrome.action.onClicked.addListener(onIconClicked)
    chrome.runtime.onMessage.addListener(onMessage)
    chrome.storage.onChanged.addListener(onChanged)
    return () => {
      chrome.tabs.onActivated.removeListener(onActivated)
      chrome.tabs.onUpdated.removeListener(onUpdated)
      chrome.action.onClicked.removeListener(onIconClicked)
      chrome.runtime.onMessage.removeListener(onMessage)
      chrome.storage.onChanged.removeListener(onChanged)
    }
  }, [loadState, refreshSession])

  const openInTab = (url: string) => {
    void chrome.tabs.create({ url })
  }

  const toggleScanning = async () => {
    if (!state) return
    setActionError(null)
    try {
      if (state.scanning) {
        await chrome.runtime.sendMessage({ type: 'SET_SCANNING', on: false })
        await loadState()
        return
      }
      // Already given when the extension was loaded, so this asks only if the person took it away.
      const granted = await chrome.permissions.request({ origins: [...WEB_HOST_PERMISSIONS] })
      if (!granted) {
        setActionError('The browser did not grant access to websites.')
        return
      }
      await chrome.runtime.sendMessage({ type: 'SET_SCANNING', on: true })
      await loadState()
    } catch {
      setActionError(state.scanning ? 'Could not stop scanning.' : 'Could not start scanning.')
    }
  }

  /** Asks the background to do something, then shows the list as it is afterwards. */
  const ask = async (message: PanelMessage) => {
    setActionError(null)
    try {
      await chrome.runtime.sendMessage(message)
      await loadState()
    } catch {
      setActionError('Could not reach the extension background.')
    }
  }

  const send = async () => {
    if (ticked.length === 0) return
    await ask({ type: 'SEND_POSTS', keys: ticked.map((post) => post.key) })
    await refreshSession()
  }

  const clear = () => ask(filtered ? { type: 'CLEAR_LIST', keys: shown.map((post) => post.key) } : { type: 'CLEAR_LIST' })

  const addPage = async () => {
    if (!tab?.url || !canAddPage) return
    await ask({ type: 'ADD_PAGE', page: { url: tab.url, title: tab.title ?? tab.url } })
  }

  const showAgain = async () => {
    if (!tab || typeof tab.id !== 'number' || showingAgain) return
    setActionError(null)
    setShowingAgain(true)
    try {
      const response: unknown = await chrome.runtime.sendMessage({ type: 'SHOW_AGAIN', tabId: tab.id } satisfies PanelMessage)
      if (isRecord(response) && response.ok === false) throw new Error('Show again failed')
      await loadState()
    } catch {
      setActionError('Could not reach the extension background.')
    } finally {
      setShowingAgain(false)
    }
  }

  const copyReport = async () => {
    if (!state?.scanReport) return
    const text = scanReportText(state.scanReport.stats, state.scanReport.cardCount)
    try {
      await navigator.clipboard.writeText(text)
      setCopyStatus('Copied.')
    } catch {
      setCopyStatus('Could not copy.')
    }
  }

  const posts = state?.posts ?? []
  const { groups, filtered, shown } = useFilters(posts)
  const sending = state?.sendState.status === 'sending'
  const hasPosts = posts.length > 0
  // Everything below the filters is about the posts that are shown, never about hidden ones.
  const ticked = shown.filter((post) => selected.has(post.key))
  const allSelected = shown.length > 0 && ticked.length === shown.length
  const canSend = session === 'ready' && ticked.length > 0 && !sending
  const tabUrl = (() => {
    if (!tab?.url) return null
    try {
      return new URL(tab.url)
    } catch {
      return null
    }
  })()
  const isLinkedIn = tabUrl ? /(^|\.)linkedin\.com$/i.test(tabUrl.hostname) : false
  const isJobVault = tabUrl ? tabUrl.origin === new URL(APP_URL).origin : false
  const canAddPage =
    tabUrl !== null &&
    (tabUrl.protocol === 'http:' || tabUrl.protocol === 'https:') &&
    !isLinkedIn &&
    !isJobVault
  const scanReport = state?.scanReport ?? null
  const knownCount = scanReport?.known.length ?? 0
  const noPostsRecognised = Boolean(isLinkedIn && state?.scanning && scanReport?.cardCount === 0)

  const toggleSelected = (key: string) => {
    setSelected((previous) => {
      const next = new Set(previous)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const toggleAll = () => {
    setSelected((previous) => {
      const next = new Set(previous)
      for (const post of shown) {
        if (allSelected) next.delete(post.key)
        else next.add(post.key)
      }
      return next
    })
  }

  const banner = (() => {
    if (session === 'signed-out') {
      return (
        <div className="banner">
          <p>You are not signed in to JobVault.</p>
          <button type="button" onClick={() => openInTab(`${APP_URL}/login`)}>
            Sign in
          </button>
        </div>
      )
    }
    if (session === 'no-key') {
      return (
        <div className="banner">
          <p>No Gemini key is saved. Add one in Profile before sending posts.</p>
          <a href={`${APP_URL}/profile`} target="_blank" rel="noopener noreferrer">
            Open Profile
          </a>
        </div>
      )
    }
    if (session === 'unreachable') {
      return (
        <div className="banner">
          <p>JobVault could not be reached.</p>
        </div>
      )
    }
    return null
  })()

  const summary = state ? sendSummary(state.sendState) : null

  return (
    <div className="panel">
      <header className="header">
        <h1>JobVault</h1>
        <button
          type="button"
          className={state?.scanning ? undefined : 'primary'}
          disabled={!state}
          onClick={() => void toggleScanning()}
        >
          {state?.scanning ? 'Stop scan' : 'Start scan'}
        </button>
      </header>

      {banner}
      {actionError ? <p className="error">{actionError}</p> : null}
      {noPostsRecognised ? <p className="notice">Scanning, but no posts recognised on this page</p> : null}

      <div className="toolbar">
        <span className="count">{posts.length} collected</span>
        <button type="button" onClick={toggleAll} disabled={shown.length === 0 || sending}>
          Select all
        </button>
      </div>

      {hasPosts ? groups.map((group) => <FilterButtons key={group.label} group={group} />) : null}

      {!state ? (
        <p className="empty">Loading…</p>
      ) : hasPosts && shown.length === 0 ? (
        <p className="empty">No posts for this website and role.</p>
      ) : hasPosts ? (
        <ul className="posts">
          {shown.map((post) => (
            <PostRow
              key={post.key}
              post={post}
              selected={selected.has(post.key)}
              disabled={sending}
              onToggle={() => toggleSelected(post.key)}
              onRemove={() => void ask({ type: 'REMOVE_POST', key: post.key })}
            />
          ))}
        </ul>
      ) : (
        <p className="empty">
          {state.scanning
            ? 'Scanning. Jobs you come across appear here.'
            : 'No posts yet. Press Start scan, then browse LinkedIn, job sites or company career pages.'}
        </p>
      )}

      {knownCount > 0 ? (
        <div className="known-row">
          <p className="known">
            {knownCount === 1
              ? '1 post here is not listed, because you sent or removed it before.'
              : `${knownCount} posts here are not listed, because you sent or removed them before.`}
          </p>
          <button type="button" onClick={() => void showAgain()} disabled={showingAgain}>
            {knownCount === 1 ? 'Show it' : 'Show them'}
          </button>
        </div>
      ) : null}
      {state?.sendState.status === 'sending' ? (
        <p className="sending" role="status">
          Sending {state.sendState.done} of {state.sendState.total}…
        </p>
      ) : null}
      {summary ? <p className="send-summary">{summary}</p> : null}

      {canAddPage ? (
        <div className="add-page">
          <button type="button" onClick={() => void addPage()} disabled={sending}>
            Add this page
          </button>
        </div>
      ) : null}

      <div className="actions">
        <button type="button" className="primary" onClick={() => void send()} disabled={!canSend}>
          Send {ticked.length} to JobVault
        </button>
        <button type="button" onClick={() => void clear()} disabled={shown.length === 0 || sending}>
          {filtered ? 'Clear shown' : 'Clear list'}
        </button>
      </div>

      <div className="footer">
        <button type="button" onClick={() => openInTab(`${APP_URL}/pending`)}>
          Open Pending posts
        </button>
      </div>

      {scanReport ? (
        <details className="report">
          <summary>Scan report</summary>
          <pre>{scanReportText(scanReport.stats, scanReport.cardCount)}</pre>
          <button type="button" onClick={() => void copyReport()}>
            Copy report
          </button>
          {copyStatus ? <span className="copy-status">{copyStatus}</span> : null}
        </details>
      ) : null}
    </div>
  )
}
