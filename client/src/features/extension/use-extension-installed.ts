import { useEffect, useState } from 'react'

/** Fixed by the `key` in extension/src/manifest.ts, so it is the same in every browser. Not a secret. */
const EXTENSION_ID = 'dkbeagedmaoafbmjlfebanbjnopghmdc'

interface ExtensionRuntime {
  sendMessage: (extensionId: string, message: unknown, respond: (answer?: unknown) => void) => void
  /** Set while `respond` runs when nobody answered. Reading it keeps the browser from logging an error. */
  lastError?: unknown
}

// Browsers give a page `chrome.runtime` only when an installed extension lists the page's address in its manifest.
function extensionRuntime(): ExtensionRuntime | undefined {
  return (globalThis as { chrome?: { runtime?: ExtensionRuntime } }).chrome?.runtime
}

function askExtension(): Promise<boolean> {
  return new Promise((resolve) => {
    const runtime = extensionRuntime()
    if (!runtime) return resolve(false)
    runtime.sendMessage(EXTENSION_ID, { type: 'GET_VERSION' }, (answer) => {
      void runtime.lastError
      resolve(typeof answer === 'object' && answer !== null && 'version' in answer)
    })
  })
}

/**
 * Whether this browser has the extension; `null` until that is known. Asked again whenever the person comes back to
 * the page, so it changes by itself after they load the extension on the browser's own page.
 */
export function useExtensionInstalled(): boolean | null {
  const [installed, setInstalled] = useState<boolean | null>(null)

  useEffect(() => {
    let current = true
    const check = () => {
      void askExtension().then((answer) => {
        if (current) setInstalled(answer)
      })
    }
    check()
    window.addEventListener('focus', check)
    document.addEventListener('visibilitychange', check)
    return () => {
      current = false
      window.removeEventListener('focus', check)
      document.removeEventListener('visibilitychange', check)
    }
  }, [])

  return installed
}
