import type { ReactNode } from 'react'
import { parseWebUrl } from '@/lib/web-url'

/**
 * Web addresses as people write them: with http(s), with www, or from the short-link sites job posts use. Other bare
 * names are left alone, because "Node.js/Express" looks like an address too.
 */
const ADDRESS = /(?:https?:\/\/|\bwww\.|\b(?:forms\.gle|bit\.ly|lnkd\.in|tinyurl\.com|t\.me|wa\.me)\/)[^\s<>"“”]+/gi

const count = (text: string, character: string) => text.split(character).length - 1

/** Leaves out the full stop or bracket that belongs to the sentence, but keeps a bracket the address itself opened. */
function withoutSentenceEnd(address: string): string {
  let result = address
  for (;;) {
    const last = result.at(-1) ?? ''
    const isStray =
      /[.,;:!?'’*_]/.test(last) ||
      (last === ')' && count(result, ')') > count(result, '(')) ||
      (last === ']' && count(result, ']') > count(result, '['))
    if (!isStray) return result
    result = result.slice(0, -1)
  }
}

/** Only http and https, and no "https://bank.com@evil.com", which names one site and opens another. */
function toHref(address: string): string | null {
  const url = parseWebUrl(/^https?:\/\//i.test(address) ? address : `https://${address}`)
  return url && url.username === '' && url.password === '' ? url.href : null
}

/** Plain text from a person or a web page, with its web addresses as links. Nothing in it is read as HTML. */
export function LinkedText({ text }: { text: string }) {
  const parts: ReactNode[] = []
  let end = 0
  for (const match of text.matchAll(ADDRESS)) {
    const address = withoutSentenceEnd(match[0])
    const href = toHref(address)
    if (!href) continue
    parts.push(
      text.slice(end, match.index),
      <a
        key={match.index}
        href={href}
        target="_blank"
        rel="noopener noreferrer nofollow"
        className="text-primary underline underline-offset-4 wrap-anywhere hover:text-primary/80 focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        {address}
        <span className="sr-only"> (opens in a new tab)</span>
      </a>,
    )
    end = match.index + address.length
  }
  parts.push(text.slice(end))
  return <>{parts}</>
}
