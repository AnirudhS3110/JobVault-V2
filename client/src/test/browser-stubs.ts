/**
 * jsdom has no layout engine and lacks several browser APIs that Radix UI and the theme code use.
 * These stubs are the smallest working versions; they do not imitate real layout.
 */

const DEFAULT_WIDTH = 1280

interface Viewport {
  width: number
  prefersDark: boolean
}

const viewport: Viewport = { width: DEFAULT_WIDTH, prefersDark: false }
const listeners = new Set<{ query: string; notify: () => void }>()

/** jsdom does not implement visualViewport; this stands in for the phone keyboard height changes. */
class VisualViewportStub extends EventTarget {
  height: number
  scale = 1

  constructor(height: number) {
    super()
    this.height = height
  }
}

const KEYBOARD_HEIGHT = 320
let visualViewportStub: VisualViewportStub | null = null

/** Pretends the phone's on-screen keyboard is open (or closed), telling both viewport listeners. */
export function setKeyboardOpen(open: boolean): void {
  if (!visualViewportStub) {
    visualViewportStub = new VisualViewportStub(window.innerHeight)
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: visualViewportStub })
  }
  const baseHeight = window.innerHeight || 768
  visualViewportStub.height = open ? Math.max(0, baseHeight - KEYBOARD_HEIGHT) : baseHeight
  visualViewportStub.scale = 1
  visualViewportStub.dispatchEvent(new Event('resize'))
  window.dispatchEvent(new Event('resize'))
}

function matches(query: string): boolean {
  const min = /\(min-width:\s*(\d+)px\)/.exec(query)
  if (min?.[1]) return viewport.width >= Number(min[1])
  const max = /\(max-width:\s*(\d+)px\)/.exec(query)
  if (max?.[1]) return viewport.width <= Number(max[1])
  if (query.includes('prefers-color-scheme: dark')) return viewport.prefersDark
  return false
}

function matchMediaStub(query: string): MediaQueryList {
  const entries = new Set<EventListenerOrEventListenerObject>()
  return {
    get matches() {
      return matches(query)
    },
    media: query,
    onchange: null,
    addEventListener: (_type: string, listener: EventListenerOrEventListenerObject) => {
      entries.add(listener)
      listeners.add({
        query,
        notify: () => {
          const event = new Event('change')
          entries.forEach((fn) => (typeof fn === 'function' ? fn(event) : fn.handleEvent(event)))
        },
      })
    },
    removeEventListener: (_type: string, listener: EventListenerObject | EventListener) => {
      entries.delete(listener)
    },
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => true,
  }
}

/** Pretends the browser window is `width` px wide and tells every media-query listener. */
export function setViewport(width: number): void {
  viewport.width = width
  listeners.forEach((entry) => entry.notify())
}

/** Pretends the operating system is (or is not) in dark mode. */
export function setSystemDark(prefersDark: boolean): void {
  viewport.prefersDark = prefersDark
  listeners.forEach((entry) => entry.notify())
}

export function resetBrowserStubs(): void {
  viewport.width = DEFAULT_WIDTH
  viewport.prefersDark = false
  listeners.clear()
  visualViewportStub = null
  Reflect.deleteProperty(window, 'visualViewport')
  window.localStorage.clear()
  document.documentElement.classList.remove('dark')
}

export function installBrowserStubs(): void {
  window.matchMedia = matchMediaStub

  class ResizeObserverStub {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  }
  window.ResizeObserver = ResizeObserverStub

  // Radix Select/DropdownMenu call these on elements; jsdom does not implement them.
  Element.prototype.hasPointerCapture = () => false
  Element.prototype.setPointerCapture = () => undefined
  Element.prototype.releasePointerCapture = () => undefined
  Element.prototype.scrollIntoView = () => undefined
}
