/** Main text of a web page, without page chrome, cookie banners and lists of other jobs. */

import { readText } from '../read-text'

const SKIP_SELECTOR = [
  'nav',
  'footer',
  'aside',
  '[role="navigation"]',
  '[role="banner"]',
  '[role="contentinfo"]',
  '[role="dialog"]',
  '[id*="cookie" i]',
  '[class*="cookie" i]',
  '[class*="cookie-banner" i]',
  '[class*="cookie-consent" i]',
  '[class*="cookie-notice" i]',
  '[class*="cookie-popup" i]',
  '[class*="cookie-law" i]',
  '[data-testid*="cookie" i]',
  '[aria-label*="cookie" i]',
  '#onetrust-banner-sdk',
  '#onetrust-consent-sdk',
  '#CybotCookiebotDialog',
  '.cc-window',
  '.cc-banner',
  '[class*="consent-banner" i]',
  '[id*="consent-banner" i]',
  '[class*="similar-job" i]',
  '[id*="similar-job" i]',
  '[class*="related-job" i]',
  '[id*="related-job" i]',
  '[class*="recommended-job" i]',
  '[id*="recommended-job" i]',
  '[class*="more-job" i]',
  '[id*="more-job" i]',
  '[data-testid*="similar-job" i]',
  '[data-testid*="related-job" i]',
  '[data-testid*="recommended-job" i]',
].join(', ')

const HEADING_SELECTOR = 'h1, h2, h3, h4, h5, h6, [role="heading"]'
const SIMILAR_JOBS_RE = /\b(?:similar|recommended|related|more|other)\s+jobs?\b/i

function isDocument(root: Document | Element): root is Document {
  return root.nodeType === 9
}

function pickContent(root: Document | Element): Element | null {
  if (isDocument(root)) {
    return (
      root.querySelector('main') ??
      root.querySelector('[role="main"]') ??
      root.querySelector('article') ??
      root.body ??
      root.documentElement
    )
  }
  if (root.matches('main, [role="main"], article')) return root
  return (
    root.querySelector('main') ??
    root.querySelector('[role="main"]') ??
    root.querySelector('article') ??
    root
  )
}

/** A detached, cleaned copy of the page's main content. The live page is never changed. */
export function cloneMainContent(root: Document | Element): Element | null {
  const content = pickContent(root)
  if (!content) return null
  const clone = content.cloneNode(true) as Element
  for (const element of Array.from(clone.querySelectorAll(SKIP_SELECTOR))) {
    element.remove()
  }
  // The site's own header goes; one with the page's heading often holds the job's place and company.
  for (const header of Array.from(clone.querySelectorAll('header'))) {
    if (!header.querySelector('h1')) header.remove()
  }
  // The application form is not the job. Some sites put the whole page in a form; that one stays.
  const length = clone.textContent?.length ?? 0
  for (const form of Array.from(clone.querySelectorAll('form'))) {
    if (!form.querySelector('h1') && (form.textContent?.length ?? 0) < length / 2) form.remove()
  }
  const sections: Element[] = clone.matches('section, [role="region"]')
    ? [clone]
    : []
  sections.push(...Array.from(clone.querySelectorAll('section, [role="region"]')))
  for (const section of sections) {
    const heading = Array.from(section.querySelectorAll(HEADING_SELECTOR)).find(
      (el) => el.closest('section, [role="region"]') === section,
    )
    if (!heading) continue
    const headingText = (heading.textContent ?? '').replace(/\s+/g, ' ').trim()
    if (!SIMILAR_JOBS_RE.test(headingText)) continue
    if (section === clone) clone.replaceChildren()
    else section.remove()
  }
  return clone
}

export function readMainText(root: Document | Element): string {
  const clone = cloneMainContent(root)
  return clone ? readText(clone) : ''
}
