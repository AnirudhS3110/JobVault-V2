import { parseExtensionMessage } from '../messages'
import { createReporter } from './reporter'
import { isJobSystem } from './web/addresses'
import { createWebScanner } from './web/web-scanner'

interface WebWindow extends Window {
  __jobvaultWeb?: { stop: () => void }
}

function canScanThisWindow(): boolean {
  let inFrame: boolean
  try {
    inFrame = window.top !== window
  } catch {
    inFrame = true
  }
  return !inFrame || isJobSystem(location.hostname)
}

if (canScanThisWindow()) {
  const win = window as WebWindow
  win.__jobvaultWeb?.stop()

  let stopped = false
  const reporter = createReporter({
    send: async (message) => {
      try {
        return (await chrome.runtime.sendMessage(message)) as unknown
      } catch (error) {
        // The extension was updated or removed: this copy can never report again.
        if (!chrome.runtime?.id) stop()
        throw error
      }
    },
    onStop: () => stop(),
  })
  const scanner = createWebScanner({
    root: document,
    onPosts: (posts, stats) => reporter.report(posts, stats, scanner.cardCount()),
  })

  const stop = () => {
    if (stopped) return
    stopped = true
    scanner.stop()
    reporter.stop()
    chrome.runtime.onMessage.removeListener(onMessage)
    if (win.__jobvaultWeb?.stop === stop) delete win.__jobvaultWeb
  }

  const onMessage = (raw: unknown) => {
    const message = parseExtensionMessage(raw)
    if (message?.type === 'SCANNING_OFF') stop()
  }

  win.__jobvaultWeb = { stop }
  chrome.runtime.onMessage.addListener(onMessage)
  scanner.start()
}
