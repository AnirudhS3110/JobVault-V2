import {
  isAllowedSender,
  isScanReport,
  parseExtensionMessage,
  type ExtensionMessage,
  type PanelShownMessage,
  type PanelState,
  type ScanReport,
} from '../messages'
import { emptyStats, type CollectedPost } from '../types'
import {
  handlePermissionsRemoved,
  initScanning,
  LINKEDIN_ORIGIN,
  SCANNING_KEY,
  startScanning,
  stopScanning,
  updateBadge,
} from './scanning'
import { appStore, endInterruptedSend, readSendState, sendPosts } from './send'

const scanReports = new Map<number, ScanReport>()
const SCAN_REPORTS_KEY = 'scanReports'
const MAX_KNOWN = 100

function logError(error: unknown): void {
  console.error('[JobVault]', error)
}

function reportMap(raw: unknown): Record<string, ScanReport> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {}
  const out: Record<string, ScanReport> = {}
  for (const [key, value] of Object.entries(raw)) {
    if (isScanReport(value)) out[key] = value
  }
  return out
}

function normalizeKnown(posts: CollectedPost[]): CollectedPost[] {
  const byKey = new Map<string, CollectedPost>()
  for (const post of posts) {
    const existing = byKey.get(post.key)
    if (!existing || post.collectedAt >= existing.collectedAt) byKey.set(post.key, post)
  }
  return [...byKey.values()].sort((a, b) => b.collectedAt - a.collectedAt).slice(0, MAX_KNOWN)
}

async function writeScanReport(tabId: number, report: ScanReport): Promise<void> {
  scanReports.set(tabId, report)
  const data = await chrome.storage.session.get(SCAN_REPORTS_KEY)
  const reports = reportMap(data[SCAN_REPORTS_KEY])
  reports[String(tabId)] = report
  await chrome.storage.session.set({ [SCAN_REPORTS_KEY]: reports })
}

async function saveScanReport(tabId: number, report: ScanReport): Promise<void> {
  const previous = await loadScanReport(tabId)
  // The numbers start again when the page was loaded again.
  const known =
    previous && report.stats.seen >= previous.stats.seen
      ? normalizeKnown([...previous.known, ...report.known])
      : normalizeKnown(report.known)
  await writeScanReport(tabId, { ...report, known })
}

/** A page inside the tab adds the posts it hides, but its numbers are not the tab's own. */
async function addKnownFromFrame(tabId: number, known: CollectedPost[]): Promise<void> {
  if (known.length === 0) return
  const report = (await loadScanReport(tabId)) ?? { cardCount: 0, stats: emptyStats(), known: [] }
  await writeScanReport(tabId, { ...report, known: normalizeKnown([...report.known, ...known]) })
}

async function loadScanReport(tabId: number): Promise<ScanReport | null> {
  const cached = scanReports.get(tabId)
  if (cached) return cached
  const data = await chrome.storage.session.get(SCAN_REPORTS_KEY)
  return reportMap(data[SCAN_REPORTS_KEY])[String(tabId)] ?? null
}

async function refreshBadge(): Promise<void> {
  const posts = await appStore().list()
  await updateBadge(posts.length)
}

/** A post without a link does not say where it is from, so the page it was seen on is kept with it. */
function withSeenOn(posts: CollectedPost[], pageUrl: string | undefined): CollectedPost[] {
  if (!pageUrl || !URL.canParse(pageUrl)) return posts
  const seenOn = new URL(pageUrl).hostname
  return posts.map((post) => (post.url === null ? { ...post, seenOn } : post))
}

async function handleMessage(raw: unknown, sender: chrome.runtime.MessageSender): Promise<unknown> {
  const message = parseExtensionMessage(raw)
  if (!message || !isAllowedSender(message, sender, chrome.runtime.id)) {
    return { ok: false }
  }
  switch (message.type) {
    case 'REPORT_POSTS': {
      const tabId = sender.tab?.id
      if (typeof tabId !== 'number') return { ok: false }
      const stored = await chrome.storage.local.get(SCANNING_KEY)
      if (stored[SCANNING_KEY] !== true) return { ok: false, stop: true }
      const known = await appStore().merge(withSeenOn(message.posts, sender.url ?? sender.tab?.url))
      if (sender.frameId === undefined || sender.frameId === 0) {
        await saveScanReport(tabId, { cardCount: message.cardCount, stats: message.stats, known })
      } else {
        await addKnownFromFrame(tabId, known)
      }
      await refreshBadge()
      return { ok: true }
    }
    case 'GET_STATE': {
      const stored = await chrome.storage.local.get(SCANNING_KEY)
      const state: PanelState = {
        scanning: stored[SCANNING_KEY] === true,
        posts: await appStore().list(),
        sendState: await readSendState(),
        scanReport: message.tabId !== null ? await loadScanReport(message.tabId) : null,
      }
      return { ok: true, state }
    }
    case 'SET_SCANNING': {
      if (message.on) await startScanning()
      else await stopScanning()
      return { ok: true }
    }
    case 'SEND_POSTS': {
      const state = await sendPosts(message.keys)
      await refreshBadge()
      return { ok: true, state }
    }
    case 'REMOVE_POST': {
      // Remembered, so it does not come back the next time it is scrolled past.
      await appStore().remove([message.key])
      await refreshBadge()
      return { ok: true }
    }
    case 'CLEAR_LIST': {
      if (message.keys) await appStore().remove(message.keys)
      else await appStore().clear()
      await refreshBadge()
      return { ok: true }
    }
    case 'SHOW_AGAIN': {
      const report = await loadScanReport(message.tabId)
      if (!report || report.known.length === 0) return { ok: true }
      await appStore().restore(report.known)
      await writeScanReport(message.tabId, { ...report, known: [] })
      await refreshBadge()
      return { ok: true }
    }
    case 'ADD_PAGE': {
      if (!/^https?:\/\//i.test(message.page.url)) return { ok: false }
      const post: CollectedPost = {
        key: `page:${message.page.url}`,
        kind: 'PAGE',
        url: message.page.url,
        linkSource: 'address',
        // Empty on purpose: JobVault then opens the page.
        text: '',
        cutOff: false,
        author: null,
        title: message.page.title.trim() || null,
        company: null,
        location: null,
        audience: 'UNKNOWN',
        collectedAt: Date.now(),
      }
      await appStore().merge([post], { again: true })
      await refreshBadge()
      return { ok: true }
    }
    default:
      return { ok: false }
  }
}

chrome.runtime.onMessage.addListener(
  (raw: unknown, sender: chrome.runtime.MessageSender, sendResponse: (response: unknown) => void) => {
    handleMessage(raw, sender).then(sendResponse, (error: unknown) => {
      logError(error)
      sendResponse({ ok: false })
    })
    return true
  },
)

// Not `openPanelOnActionClick`: only this event also lets the extension see the address of the page, which
// "Add this page" needs. When the panel is already open this does nothing, and the panel handles the click.
chrome.action.onClicked.addListener((tab) => {
  void chrome.sidePanel.open({ windowId: tab.windowId }).then(() => {
    const message: PanelShownMessage = { type: 'PANEL_SHOWN', windowId: tab.windowId }
    // A panel that is only just loading does not listen yet, and has nothing to do.
    return chrome.runtime.sendMessage(message).catch(() => undefined)
  }, logError)
})

// How JobVault's "Get the extension" page sees that the extension is there. A web page can ask nothing else.
chrome.runtime.onMessageExternal.addListener((raw: unknown, _sender, sendResponse: (response: unknown) => void) => {
  if (typeof raw === 'object' && raw !== null && 'type' in raw && raw.type === 'GET_VERSION') {
    sendResponse({ version: chrome.runtime.getManifest().version })
  }
})

chrome.permissions.onRemoved.addListener((permissions) => {
  void handlePermissionsRemoved(permissions).catch(logError)
})

// Runs every time the browser wakes this worker, also when the browser itself starts.
void initScanning().catch(logError)
void refreshBadge().catch(logError)
chrome.runtime.onInstalled.addListener(() => {
  void initScanning({ openTabs: true }).catch(logError)
})
// Without a listener the browser would not wake this worker when it starts.
chrome.runtime.onStartup.addListener(() => undefined)
void endInterruptedSend().catch(logError)

export { handleMessage, LINKEDIN_ORIGIN }
export type { ExtensionMessage }
