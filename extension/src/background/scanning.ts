import { WEB_HOST_PERMISSIONS } from '../manifest'
import type { BackgroundMessage } from '../messages'
import { isWebScanned, WEB_EXCLUDED_MATCHES } from './sites'

export const LINKEDIN_ORIGIN = 'https://www.linkedin.com/*'
export const SCANNING_KEY = 'scanning'
const SCRIPT_IDS = ['jobvault-page-ids', 'jobvault-feed', 'jobvault-web']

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
  {
    id: 'jobvault-web',
    matches: [...WEB_HOST_PERMISSIONS],
    excludeMatches: [...WEB_EXCLUDED_MATCHES],
    js: ['web.js'],
    runAt: 'document_idle',
    world: 'ISOLATED',
    allFrames: true,
    persistAcrossSessions: true,
  },
]

const STOP_MESSAGE: BackgroundMessage = { type: 'SCANNING_OFF' }

function isLinkedInTab(tab: chrome.tabs.Tab): boolean {
  return typeof tab.url === 'string' && tab.url.startsWith('https://www.linkedin.com/')
}

function isScannedTab(tab: chrome.tabs.Tab): boolean {
  return typeof tab.url === 'string' && (isLinkedInTab(tab) || isWebScanned(tab.url))
}

async function scannedTabs(): Promise<chrome.tabs.Tab[]> {
  const tabs = await chrome.tabs.query({})
  return tabs.filter((tab) => typeof tab.id === 'number' && isScannedTab(tab))
}

let registering: Promise<void> = Promise.resolve()

/** One at a time: the browser can start the extension twice at once, and refuses a script it already has. */
function registerContentScripts(): Promise<void> {
  const next = registering.then(registerMissingScripts)
  registering = next.catch(() => undefined)
  return next
}

function scriptShape(script: chrome.scripting.RegisteredContentScript): string {
  return JSON.stringify({
    id: script.id ?? '',
    matches: script.matches ?? [],
    excludeMatches: script.excludeMatches ?? [],
    js: script.js ?? [],
    css: script.css ?? [],
    runAt: script.runAt ?? 'document_idle',
    world: script.world ?? 'ISOLATED',
    allFrames: script.allFrames ?? false,
    persistAcrossSessions: script.persistAcrossSessions ?? true,
  })
}

async function registerMissingScripts(): Promise<void> {
  const existing = await chrome.scripting.getRegisteredContentScripts()
  const byId = new Map(existing.map((script) => [script.id, script]))
  const missing: chrome.scripting.RegisteredContentScript[] = []
  const changed: chrome.scripting.RegisteredContentScript[] = []
  for (const script of SCRIPTS) {
    const current = script.id ? byId.get(script.id) : undefined
    if (!current) missing.push(script)
    else if (scriptShape(current) !== scriptShape(script)) changed.push(script)
  }
  if (missing.length > 0) await chrome.scripting.registerContentScripts(missing)
  if (changed.length > 0) await chrome.scripting.updateContentScripts(changed)
}

async function injectIntoTab(tab: chrome.tabs.Tab): Promise<void> {
  const tabId = tab.id
  if (typeof tabId !== 'number' || typeof tab.url !== 'string') return
  try {
    if (isLinkedInTab(tab)) {
      await chrome.scripting.executeScript({ target: { tabId }, files: ['page-ids.js'], world: 'MAIN' })
      await chrome.scripting.executeScript({ target: { tabId }, files: ['feed.js'] })
    } else if (isWebScanned(tab.url)) {
      await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: ['web.js'] })
    }
  } catch (error) {
    // A sleeping or crashed tab. It is scanned once it is loaded again.
    console.warn('[JobVault] A tab could not be scanned yet', error)
  }
}

async function injectIntoOpenTabs(): Promise<void> {
  const tabs = await chrome.tabs.query({})
  await Promise.all(tabs.map((tab) => injectIntoTab(tab)))
}

let starting: Promise<void> | null = null

/** Starts scanning once: registers the scripts and injects them into open scanned tabs. */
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
  const tabs = await scannedTabs()
  await Promise.all(
    tabs.map(async (tab) => {
      const tabId = tab.id
      if (typeof tabId !== 'number') return
      try {
        await chrome.tabs.sendMessage(tabId, STOP_MESSAGE)
      } catch {
        // The tab may have navigated away or never had the content script; nothing is left to stop there.
      }
    }),
  )
  const existing = await chrome.scripting.getRegisteredContentScripts()
  const ids = existing
    .map((script) => script.id)
    .filter((id): id is string => typeof id === 'string' && SCRIPT_IDS.includes(id))
  if (ids.length > 0) await chrome.scripting.unregisterContentScripts({ ids })
  await chrome.storage.local.set({ [SCANNING_KEY]: false })
}

/** The person can take the permission away in the browser's own settings. */
export async function handlePermissionsRemoved(permissions: chrome.permissions.Permissions): Promise<void> {
  const removed = permissions.origins ?? []
  if (!removed.some((origin) => (WEB_HOST_PERMISSIONS as readonly string[]).includes(origin))) return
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
  const hasPermission = await chrome.permissions.contains({ origins: [...WEB_HOST_PERMISSIONS] })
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
