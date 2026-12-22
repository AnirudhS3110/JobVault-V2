import { useEffect, useState, type RefObject } from 'react'

/** Space kept between a stuck element and the edge of the window. */
export const STICKY_GAP_PX = 24

/**
 * The `top` of a sticky element. One that fits the window sticks at its top. A taller one gets a negative `top`, so it
 * scrolls with the page until its end is in view and sticks there, without a scrollbar of its own.
 */
export function stickyTop(elementHeight: number, windowHeight: number): number {
  return Math.min(STICKY_GAP_PX, windowHeight - elementHeight - STICKY_GAP_PX)
}

/** Keeps `stickyTop` right while the element (sections fold, options load) or the window changes height. */
export function useStickyTop(ref: RefObject<HTMLElement | null>, enabled: boolean): number {
  const [top, setTop] = useState(STICKY_GAP_PX)

  useEffect(() => {
    const element = ref.current
    if (!enabled || !element) return
    const measure = () => setTop(stickyTop(element.offsetHeight, window.innerHeight))
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    window.addEventListener('resize', measure)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [ref, enabled])

  return top
}
