// Chrome fires `beforeinstallprompt` before the app's code has loaded. main.tsx calls
// captureInstallPrompt() at startup, before React mounts, so the event is kept until Profile opens.

export interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform?: string }>
}

export type InstallState = 'installed' | 'prompt' | 'ios' | 'other'

let deferredPrompt: BeforeInstallPromptEvent | null = null
let listening = false
const listeners = new Set<() => void>()

function notify(): void {
  for (const listener of listeners) listener()
}

export function captureInstallPrompt(): void {
  if (listening) return
  listening = true
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault()
    deferredPrompt = event as BeforeInstallPromptEvent
    notify()
  })
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null
    notify()
  })
}

export function subscribeInstallPrompt(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** True when the person opened JobVault as an installed app rather than in a browser tab. */
export function isAppInstalled(): boolean {
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches === true
  const iosStandalone = (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  return standalone || iosStandalone
}

/** iPhone, iPad and iPadOS (which reports itself as a Mac with touch). */
export function isAppleTouchDevice(navigator: Navigator = window.navigator): boolean {
  const userAgent = navigator.userAgent
  const touchMac = /Macintosh/.test(userAgent) && navigator.maxTouchPoints > 1
  return /iPhone|iPad|iPod/.test(userAgent) || touchMac
}

export function getInstallState(): InstallState {
  if (isAppInstalled()) return 'installed'
  if (deferredPrompt !== null) return 'prompt'
  return isAppleTouchDevice() ? 'ios' : 'other'
}

/** Uses the saved prompt once, then forgets it. Returns at once when the browser made no offer. */
export async function promptInstall(): Promise<void> {
  const prompt = deferredPrompt
  if (prompt === null) return
  deferredPrompt = null
  notify()
  try {
    await prompt.prompt()
    await prompt.userChoice
  } catch {
    // The browser refused or dismissed it; the prompt has still been used.
  }
}
