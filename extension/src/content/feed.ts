import { parseExtensionMessage } from '../messages'
import { createReporter } from './reporter'
import { createScanner } from './scanner'

interface FeedWindow extends Window {
  __jobvaultFeed?: { stop: () => void }
}

const win = window as FeedWindow
win.__jobvaultFeed?.stop()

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
const scanner = createScanner({
  root: document,
  onPosts: (posts, stats) => reporter.report(posts, stats, scanner.cardCount()),
})

const stop = () => {
  if (stopped) return
  stopped = true
  scanner.stop()
  reporter.stop()
  chrome.runtime.onMessage.removeListener(onMessage)
  if (win.__jobvaultFeed?.stop === stop) delete win.__jobvaultFeed
}

const onMessage = (raw: unknown) => {
  const message = parseExtensionMessage(raw)
  if (message?.type === 'SCANNING_OFF') stop()
}

win.__jobvaultFeed = { stop }
chrome.runtime.onMessage.addListener(onMessage)
scanner.start()
