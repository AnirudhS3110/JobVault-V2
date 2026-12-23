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

let registering: Promise<void> = Promise.resolve()

/** One at a time: the browser can start the extension twice at once, and refuses a script it already has. */
function registerContentScripts(): Promise<void> {
  const next = registering.then(registerMissingScripts)
  registering = next.catch(() => undefined)
  return next
}

async function registerMissingScripts(): Promise<void> {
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

/** Turns scanning off: stops the tabs and unregisters the scripts. */
export async function stopScanning(): Promise<void> {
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
}

/** The person can take the permission away in the browser's own settings. */
export async function handlePermissionsRemoved(permissions: chrome.permissions.Permissions): Promise<void> {
  if (!permissions.origins?.includes(LINKEDIN_ORIGIN)) return
  await stopScanning()
}

/**
 * On service worker startup: keep the registered scripts in step, or turn off if the permission is
 * gone. `openTabs` also scans the tabs that are already open: after the extension was reloaded,
 * the copy in them no longer works.
 */
export async function initScanning(options: { openTabs?: boolean } = {}): Promise<void> {
  const stored = await chrome.storage.local.get(SCANNING_KEY)
  if (stored[SCANNING_KEY] !== true) return
  const hasPermission = await chrome.permissions.contains({ origins: [LINKEDIN_ORIGIN] })
  if (!hasPermission) {
    await stopScanning()
    return
  }
  await registerContentScripts()
  if (options.openTabs) await injectIntoOpenTabs()
}

export async function updateBadge(count: number): Promise<void> {
  await chrome.action.setBadgeText({ text: count > 0 ? String(count) : '' })
}
