import type { BackgroundMessage } from '../messages'

export const LINKEDIN_ORIGIN = 'https://www.linkedin.com/*'
export const SCANNING_KEY = 'scanning'
const SCRIPT_IDS = ['jobvault-page-ids', 'jobvault-feed']

const SCRIPTS: chrome.scripting.RegisteredContentScript[] = [
  {
    id: 'jobvault-page-ids',
    matches: [LINKEDIN_ORIGIN],
    js: ['page-ids.js'],
    runAt: 'document_start',
    world: 'MAIN',
    persistAcrossSessions: true,
  },
  {
    id: 'jobvault-feed',
    matches: [LINKEDIN_ORIGIN],
    js: ['feed.js'],
    runAt: 'document_idle',
    world: 'ISOLATED',
    persistAcrossSessions: true,
  },
]

const STOP_MESSAGE: BackgroundMessage = { type: 'SCANNING_OFF' }

function isLinkedInTab(tab: chrome.tabs.Tab): boolean {
  return typeof tab.url === 'string' && tab.url.startsWith('https://www.linkedin.com/')
}

async function linkedInTabs(): Promise<chrome.tabs.Tab[]> {
  const tabs = await chrome.tabs.query({})
  return tabs.filter((tab) => typeof tab.id === 'number' && isLinkedInTab(tab))
}

async function registerContentScripts(): Promise<void> {
  const existing = await chrome.scripting.getRegisteredContentScripts()
  const existingIds = new Set(existing.map((script) => script.id))
  const missing = SCRIPTS.filter((script) => !script.id || !existingIds.has(script.id))
  if (missing.length > 0) await chrome.scripting.registerContentScripts(missing)
}

async function injectIntoOpenTabs(): Promise<void> {
  for (const tab of await linkedInTabs()) {
    const tabId = tab.id
    if (typeof tabId !== 'number') continue
    try {
      await chrome.scripting.executeScript({ target: { tabId }, files: ['page-ids.js'], world: 'MAIN' })
      await chrome.scripting.executeScript({ target: { tabId }, files: ['feed.js'] })
    } catch (error) {
      // A sleeping or crashed tab. It is scanned once it is loaded again.
      console.warn('[JobVault] A LinkedIn tab could not be scanned yet', error)
    }
  }
}

let starting: Promise<void> | null = null

/** Starts scanning once: registers the scripts and injects them into open LinkedIn tabs. */
export async function startScanning(): Promise<void> {
  if (starting) return starting
  starting = (async () => {
    const stored = await chrome.storage.local.get(SCANNING_KEY)
    if (stored[SCANNING_KEY] === true) return
    await registerContentScripts()
    await chrome.storage.local.set({ [SCANNING_KEY]: true })
    await injectIntoOpenTabs()
  })()
  try {
    await starting
  } finally {
    starting = null
  }
}

export interface StopOptions {
  removePermission?: boolean
}

/** Turns scanning off: stops the tabs, unregisters the scripts, and optionally gives the permission back. */
export async function stopScanning(options: StopOptions = {}): Promise<void> {
  for (const tab of await linkedInTabs()) {
    if (typeof tab.id !== 'number') continue
    try {
      await chrome.tabs.sendMessage(tab.id, STOP_MESSAGE)
    } catch {
      // The tab may have navigated away or never had the content script; nothing is left to stop there.
    }
  }
  const existing = await chrome.scripting.getRegisteredContentScripts()
  const ids = existing
    .map((script) => script.id)
    .filter((id): id is string => typeof id === 'string' && SCRIPT_IDS.includes(id))
  if (ids.length > 0) await chrome.scripting.unregisterContentScripts({ ids })
  await chrome.storage.local.set({ [SCANNING_KEY]: false })
  if (options.removePermission !== false) {
    await chrome.permissions.remove({ origins: [LINKEDIN_ORIGIN] })
  }
}

export async function handlePermissionsAdded(permissions: chrome.permissions.Permissions): Promise<void> {
  if (!permissions.origins?.includes(LINKEDIN_ORIGIN)) return
  await startScanning()
}

export async function handlePermissionsRemoved(permissions: chrome.permissions.Permissions): Promise<void> {
  if (!permissions.origins?.includes(LINKEDIN_ORIGIN)) return
  await stopScanning({ removePermission: false })
}

/** On service worker startup: keep the registered scripts in step, or turn off if the permission is gone. */
export async function initScanning(): Promise<void> {
  const stored = await chrome.storage.local.get(SCANNING_KEY)
  if (stored[SCANNING_KEY] !== true) return
  const hasPermission = await chrome.permissions.contains({ origins: [LINKEDIN_ORIGIN] })
  if (!hasPermission) {
    await stopScanning({ removePermission: false })
    return
  }
  await registerContentScripts()
}

export async function updateBadge(count: number): Promise<void> {
  await chrome.action.setBadgeText({ text: count > 0 ? String(count) : '' })
}
