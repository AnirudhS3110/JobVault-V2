import { createScanner } from './scanner'
import { parseExtensionMessage, type ContentMessage } from '../messages'

interface FeedWindow extends Window {
  __jobvaultFeed?: { stop: () => void }
}

const win = window as FeedWindow
win.__jobvaultFeed?.stop()

let stopped = false
const scanner = createScanner({
  root: document,
  onPosts: (posts, stats) => {
    if (stopped) return
    const message: ContentMessage = {
      type: 'REPORT_POSTS',
      posts,
      stats,
      cardCount: scanner.cardCount(),
    }
    chrome.runtime.sendMessage(message).then(
      (answer: unknown) => {
        // Scanning was turned off without this tab hearing of it.
        if (typeof answer === 'object' && answer !== null && 'stop' in answer) stop()
      },
      (error: unknown) => {
        console.warn('[JobVault] A scan report was not delivered', error)
        // The extension was updated or removed: this copy can never report again.
        if (!chrome.runtime?.id) stop()
      },
    )
  },
})

const stop = () => {
  if (stopped) return
  stopped = true
  scanner.stop()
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
