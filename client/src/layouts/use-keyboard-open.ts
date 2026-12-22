import { useCallback, useSyncExternalStore } from 'react'

/** A phone keyboard takes more than this much of the window's height. */
const KEYBOARD_THRESHOLD = 150

function isKeyboardOpen(): boolean {
  const viewport = window.visualViewport
  if (!viewport) return false
  return window.innerHeight - viewport.height * viewport.scale > KEYBOARD_THRESHOLD
}

/**
 * Whether the on-screen keyboard is open. The fixed phone navigation hides while it is, so typing near the bottom
 * of a page is not covered by its buttons. Browsers without `visualViewport` (jsdom, older phones) never report it.
 */
export function useKeyboardOpen(): boolean {
  const subscribe = useCallback((onChange: () => void) => {
    window.addEventListener('resize', onChange)
    const viewport = window.visualViewport
    viewport?.addEventListener('resize', onChange)
    viewport?.addEventListener('scroll', onChange)
    return () => {
      window.removeEventListener('resize', onChange)
      viewport?.removeEventListener('resize', onChange)
      viewport?.removeEventListener('scroll', onChange)
    }
  }, [])
  const getSnapshot = useCallback(() => isKeyboardOpen(), [])

  return useSyncExternalStore(subscribe, getSnapshot)
}
