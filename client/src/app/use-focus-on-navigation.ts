import { useEffect, useRef } from 'react'
import { useLocation } from 'react-router-dom'

/** The id every layout gives its `main` landmark (also the skip link's target). */
const MAIN_ID = 'main-content'

/** Focuses the page's `h1` (or, when it has none yet, `main`) so keyboard and screen-reader users land on the new page. */
function focusPage(): void {
  const main = document.getElementById(MAIN_ID)
  if (!main) return
  const target = main.querySelector('h1') ?? main
  // Headings are not focusable by default; -1 allows focus from code without adding a tab stop.
  if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1')
  target.focus()
}

/**
 * Moves focus to the new page when the path changes (docs/DECISIONS.md O14). Not on first load, where the browser
 * starts at the top and the skip link is the first stop, not when only the query string or hash changes:
 * searching, paging and opening the tracker sheet stay on the same page, and not for a link to a section hash,
 * whose page moves focus to that section.
 */
export function useFocusOnNavigation(): void {
  const { pathname, hash } = useLocation()
  const previous = useRef(pathname)
  // `/` has no page of its own. Starting there and being forwarded is still the first load.
  const forwarding = useRef(pathname === '/')

  useEffect(() => {
    if (previous.current === pathname) return
    previous.current = pathname
    const firstLoad = forwarding.current
    forwarding.current = false
    if (firstLoad) return
    // A link with a section hash (for example /profile#ai-key-title) leaves focus to that page's section.
    if (hash) return
    focusPage()
  }, [pathname, hash])
}
