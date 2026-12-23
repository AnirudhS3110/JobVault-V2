/**
 * Reading text from LinkedIn elements, adapted from ScrollCollector's `readText`,
 * `cleanWhitespace`, `stripMoreMarkers` and `truncateText` (PolyForm Noncommercial 1.0.0).
 * No email or phone masking: "send your resume to ..." is often the only way to apply.
 */

export const MAX_TEXT_LENGTH = 20_000

const BLOCK_TEXT_TAGS = new Set([
  'ADDRESS', 'ARTICLE', 'ASIDE', 'BLOCKQUOTE', 'DD', 'DIV', 'DL', 'DT', 'FIGCAPTION', 'FIGURE',
  'FOOTER', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HEADER', 'HR', 'LI', 'MAIN', 'OL', 'P', 'PRE',
  'SECTION', 'TABLE', 'TR', 'UL',
])

const SKIP_TEXT_TAGS = new Set([
  'SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'BUTTON', 'SVG', 'IFRAME', 'INPUT', 'TEXTAREA',
  'SELECT', 'IMG', 'VIDEO', 'AUDIO', 'CANVAS',
])

/** Screen-reader-only duplicates (LinkedIn renders names and labels twice). */
const HIDDEN_CLASS_RE = /(?:^|\s)(?:visually-hidden|a11y-text|sr-only|screen-reader-text)(?:\s|$)/

/** Trailing "…more" / "...more" / "See more" / "Show more" / "Read more" (and "See less"). */
const MORE_MARKER_RE = /(?:\s*(?:…|\.{3})\s*(?:(?:see|show|read)\s+)?more|(?:^|\s+)(?:see|show|read)\s+(?:more|less))\s*$/i

export function cleanWhitespace(s: string): string {
  return s
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t\f\v\r]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function stripMoreMarkersOnce(text: string): string {
  let s = text.trim()
  for (let i = 0; i < 3; i++) {
    const next = s.replace(MORE_MARKER_RE, '').trim()
    if (next === s) break
    s = next
  }
  return s
}

/**
 * Reads the text of an element from the DOM, not only what is visible on screen. Hidden text
 * behind "see more" is included; buttons, script/style and screen-reader duplicates are not.
 */
export function readText(root: Element): string {
  let preserve = false
  try {
    preserve = /^pre/.test(root.ownerDocument.defaultView?.getComputedStyle(root).whiteSpace ?? '')
  } catch {
    // Detached or no styles: treat whitespace as collapsible.
  }
  const out: string[] = []
  const walk = (node: Node) => {
    for (let child = node.firstChild; child; child = child.nextSibling) {
      if (child.nodeType === 3) {
        const data = child.textContent ?? ''
        out.push(preserve ? data : data.replace(/[ \t\n\r\f]+/g, ' '))
        continue
      }
      if (child.nodeType !== 1) continue
      const element = child as Element
      const tag = element.tagName.toUpperCase()
      if (tag === 'BR') {
        out.push('\n')
        continue
      }
      if (SKIP_TEXT_TAGS.has(tag) || element.hasAttribute('hidden')) continue
      if (element.getAttribute('role') === 'button') continue
      if (HIDDEN_CLASS_RE.test(element.getAttribute('class') ?? '')) continue
      const block = BLOCK_TEXT_TAGS.has(tag)
      if (block) out.push('\n')
      walk(element)
      if (block) out.push('\n')
    }
  }
  walk(root)
  return stripMoreMarkersOnce(cleanWhitespace(out.join('')))
}

export function stripMoreMarkers(text: string): string {
  return stripMoreMarkersOnce(text)
}

function truncate(text: string, max: number): string {
  if (text.length <= max) return text
  const cut = text.slice(0, max - 1)
  const atWord = cut.replace(/\s+\S*$/, '')
  return (atWord.length > max * 0.8 ? atWord : cut) + '…'
}

/** At most 20,000 characters; `cutOff` when shortened or when the text ends in "…" or "...". */
export function fitText(text: string): { text: string; cutOff: boolean } {
  const endsCut = /(?:…|\.\.\.)\s*$/.test(text)
  if (text.length <= MAX_TEXT_LENGTH) {
    return { text, cutOff: endsCut }
  }
  return { text: truncate(text, MAX_TEXT_LENGTH), cutOff: true }
}
