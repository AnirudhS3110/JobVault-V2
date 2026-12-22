import type { ReactNode } from 'react'
import { CopyButton } from '@/components/shared/copy-button'
import { contactsInText, WEB_ADDRESS } from '@/lib/contacts-in-text'
import { parseWebUrl } from '@/lib/web-url'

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

/**
 * Plain text from a person or a web page, with its web addresses as links and its emails and known phone numbers as
 * inline copy buttons. Nothing in it is read as HTML.
 */
export function LinkedText({ text, phones = [] }: { text: string; phones?: readonly string[] }) {
  const items: { index: number; length: number; node: (key: number) => ReactNode }[] = []

  for (const match of text.matchAll(WEB_ADDRESS)) {
    const address = withoutSentenceEnd(match[0])
    const href = toHref(address)
    if (!href) continue
    items.push({
      index: match.index,
      length: address.length,
      node: (key) => (
        <a
          key={key}
          href={href}
          target="_blank"
          rel="noopener noreferrer nofollow"
          className="text-primary underline underline-offset-4 wrap-anywhere hover:text-primary/80 focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {address}
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
      ),
    })
  }
  for (const contact of contactsInText(text, phones)) {
    items.push({
      index: contact.index,
      length: contact.value.length,
      node: (key) => <CopyButton key={key} value={contact.value} variant="inline" />,
    })
  }
  items.sort((a, b) => a.index - b.index)

  const parts: ReactNode[] = []
  let end = 0
  for (const item of items) {
    if (item.index < end) continue
    parts.push(text.slice(end, item.index), item.node(item.index))
    end = item.index + item.length
  }
  parts.push(text.slice(end))
  return <>{parts}</>
}
