import { AUDIENCE_SIGNAL } from './selectors'

const LIMITED_RE = /connections only|your connections|your network|group members/i
const PUBLIC_TEXT_RE = /anyone on or off linkedin|visibility:\s*(?:public|global)/i

/** Reads the post's audience from attributes, screen-reader text and icon ids, never from the post's own text. */
export function readAudience(card: Element): 'PUBLIC' | 'LIMITED' | 'UNKNOWN' {
  const signals: string[] = []
  const svgIds: string[] = []
  const nodes: Element[] = [card, ...Array.from(card.querySelectorAll(AUDIENCE_SIGNAL))]
  for (const node of nodes) {
    const aria = node.getAttribute('aria-label')
    if (aria) signals.push(aria)
    const title = node.getAttribute('title')
    if (title) signals.push(title)
    const className = node.getAttribute('class') ?? ''
    if (/(?:^|\s)(?:visually-hidden|a11y-text|sr-only|screen-reader-text)(?:\s|$)/.test(className)) {
      signals.push(node.textContent ?? '')
    }
    if (node.tagName.toLowerCase() === 'svg') {
      const id = node.getAttribute('id')
      if (id) svgIds.push(id)
    }
  }
  const text = signals.join('\n')
  if (LIMITED_RE.test(text)) return 'LIMITED'
  if (PUBLIC_TEXT_RE.test(text) || svgIds.some((id) => /^globe/i.test(id))) return 'PUBLIC'
  return 'UNKNOWN'
}
