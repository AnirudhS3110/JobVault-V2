import { isAllowedSender, parseExtensionMessage, type ExtensionMessage, type PopupState, type ScanReport } from '../messages'
import type { CollectedPost } from '../types'
import {
  handlePermissionsAdded,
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

function logError(error: unknown): void {
  console.error('[JobVault]', error)
}

function reportMap(raw: unknown): Record<string, ScanReport> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {}
  const out: Record<string, ScanReport> = {}
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === 'object' && value !== null && 'cardCount' in value && 'stats' in value) {
      out[key] = value as ScanReport
    }
  }
  return out
}

async function saveScanReport(tabId: number, report: ScanReport): Promise<void> {
  scanReports.set(tabId, report)
  const data = await chrome.storage.session.get(SCAN_REPORTS_KEY)
  const reports = reportMap(data[SCAN_REPORTS_KEY])
  reports[String(tabId)] = report
  await chrome.storage.session.set({ [SCAN_REPORTS_KEY]: reports })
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
      await appStore().merge(message.posts)
      await saveScanReport(tabId, { cardCount: message.cardCount, stats: message.stats })
      await refreshBadge()
      return { ok: true }
    }
    case 'GET_STATE': {
      const stored = await chrome.storage.local.get(SCANNING_KEY)
      const state: PopupState = {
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
    case 'CLEAR_LIST': {
      await appStore().clear()
      await updateBadge(0)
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

chrome.permissions.onAdded.addListener((permissions) => {
  void handlePermissionsAdded(permissions).catch(logError)
})

chrome.permissions.onRemoved.addListener((permissions) => {
  void handlePermissionsRemoved(permissions).catch(logError)
})

function prepareOrigin(): void {
  void initScanning().catch(logError)
  void refreshBadge().catch(logError)
}

chrome.runtime.onInstalled.addListener(prepareOrigin)
chrome.runtime.onStartup.addListener(prepareOrigin)
prepareOrigin()
void endInterruptedSend().catch(logError)

export { handleMessage, LINKEDIN_ORIGIN }
export type { ExtensionMessage }
