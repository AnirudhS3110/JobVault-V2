export interface TextContact {
  index: number
  value: string
  kind: 'email' | 'phone'
}

interface Span {
  start: number
  end: number
}

interface Candidate extends Span {
  value: string
  kind: 'email' | 'phone'
  priority: number
}

/**
 * Web addresses as people write them: with http(s), with www, or from the short-link sites job posts use. Shared with
 * LinkedText, which draws the same addresses as links, so a contact is never taken out of one.
 */
export const WEB_ADDRESS = /(?:https?:\/\/|\bwww\.|\b(?:forms\.gle|bit\.ly|lnkd\.in|tinyurl\.com|t\.me|wa\.me)\/)[^\s<>"“”]+/gi

/** A bare domain, with an optional path, query or fragment. Not the domain part of an email. */
const DOMAIN_WITH_PATH = /(?<![\p{L}\p{N}_@.-])(?:[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?\.)+[\p{L}]{2,}(?:[/?#][^\s<>"“”]*)?(?![\p{L}\p{N}_-])/giu

/** Starts only where an address can start, so a long run of letters is read once and not again from each of them. */
const EMAIL = /(?<![A-Za-z0-9!#$%&'*+/=?^_`{|}~.-])[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?/g

/** A separator between two digits of a phone number. A full stop may not be followed by a space, or a sentence's "2 openings" would join the number. */
const PHONE_SEPARATOR = String.raw`(?:\s{1,3}|\s?[()\-]\s?|\s?\.)`
const PLUS_PHONE = new RegExp(String.raw`(?<![\p{L}\p{N}_])\+\d(?:${PHONE_SEPARATOR}?\d){7,14}(?![\p{L}\p{N}_])`, 'gu')
const INDIAN_MOBILE = new RegExp(
  String.raw`(?<![\p{L}\p{N}_])(?:(?:91|0)${PHONE_SEPARATOR}?)?[6-9](?:${PHONE_SEPARATOR}?\d){9}(?![\p{L}\p{N}_])`,
  'gu',
)

/** A contact after a currency sign or "Rs"/"INR" is an amount, not a phone number. */
const CURRENCY_WINDOW = 12
const CURRENCY_BEFORE = /(?:[₹$€£¥]|\b(?:rs|inr)\.?)\s*$/i

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function spansOf(pattern: RegExp, text: string): Span[] {
  return Array.from(text.matchAll(pattern), (match) => ({ start: match.index, end: match.index + match[0].length }))
}

function overlaps(spans: readonly Span[], start: number, end: number): boolean {
  return spans.some((span) => span.start < end && span.end > start)
}

function isValidEmailAt(text: string, start: number, end: number): boolean {
  const before = text[start - 1]
  const after = text[end]
  if (before !== undefined && /[-\p{L}\p{N}_.%+@]/u.test(before)) return false
  if (after !== undefined && /[-\p{L}\p{N}_@]/u.test(after)) return false
  return true
}

function literalPhonePattern(phone: string): RegExp {
  return new RegExp(String.raw`(?<![\p{L}\p{N}_])${escapeRegExp(phone)}(?![\p{L}\p{N}_])`, 'gu')
}

/**
 * Contacts a person can copy out of plain text, in order. Emails follow an address pattern, without the full stop that
 * ends a sentence. Phones are the job's own known numbers as written, a number with "+" and 8 to 15 digits, or an
 * Indian mobile number (10 digits starting with 6-9, optionally after 0 or 91), with spaces, dashes, dots or brackets
 * between digits. Nothing in a word, a longer number, an email, a web address or an amount is a contact.
 */
export function contactsInText(text: string, knownPhones: readonly string[] = []): TextContact[] {
  const webSpans = spansOf(WEB_ADDRESS, text)
  const domainSpans: Span[] = []
  for (const match of text.matchAll(DOMAIN_WITH_PATH)) {
    const span = { start: match.index, end: match.index + match[0].length }
    // A domain with a path or query is a web address; a bare domain only keeps a phone out of it.
    if (/[/?#]/.test(match[0])) webSpans.push(span)
    else domainSpans.push(span)
  }

  const emails: Candidate[] = []
  for (const match of text.matchAll(EMAIL)) {
    const start = match.index
    const end = start + match[0].length
    if (overlaps(webSpans, start, end)) continue
    if (!isValidEmailAt(text, start, end)) continue
    emails.push({ start, end, value: match[0], kind: 'email', priority: 0 })
  }

  const phoneCandidates: Candidate[] = []
  const addPhone = (start: number, end: number, value: string, priority: number) => {
    if (CURRENCY_BEFORE.test(text.slice(Math.max(0, start - CURRENCY_WINDOW), start))) return
    if (overlaps(webSpans, start, end) || overlaps(domainSpans, start, end) || overlaps(emails, start, end)) return
    if (value === '') return
    phoneCandidates.push({ start, end, value, kind: 'phone', priority })
  }

  for (const phone of knownPhones) {
    if (phone === '') continue
    for (const match of text.matchAll(literalPhonePattern(phone))) {
      addPhone(match.index, match.index + match[0].length, match[0], 1)
    }
  }
  for (const match of text.matchAll(PLUS_PHONE)) {
    addPhone(match.index, match.index + match[0].length, match[0], 2)
  }
  for (const match of text.matchAll(INDIAN_MOBILE)) {
    addPhone(match.index, match.index + match[0].length, match[0], 3)
  }

  const chosen: Candidate[] = []
  const all = [...emails, ...phoneCandidates].sort((a, b) => a.start - b.start || b.value.length - a.value.length || a.priority - b.priority)
  for (const candidate of all) {
    if (chosen.some((kept) => candidate.start < kept.end && candidate.end > kept.start)) continue
    chosen.push(candidate)
  }
  return chosen
    .sort((a, b) => a.start - b.start)
    .map(({ start, value, kind }) => ({ index: start, value, kind }))
}
