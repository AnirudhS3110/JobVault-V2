import type { CheerioAPI } from 'cheerio';
import { contactEmailSchema, contactPhoneSchema, phoneDigits } from '../jobs/job-contacts.js';
import { isPhoneStated, wholeEmailsIn } from './gemini.grounding.js';

/**
 * The web addresses of a page, for finding where to apply. Page text loses the address behind words
 * such as "Apply here", so those links are given to the language model as lines of their own.
 * Nothing here opens an address.
 */

const LINK_LINE = 'Link: ';
const MAX_LINKS = 8;
const MAX_CONTACT_LINKS = 5;
const MAX_LINK_CHARS = 600;
const MAX_LABEL_CHARS = 80;

/** With http(s), with www, or from the short-link sites job posts use. "Node.js/Express" is not one. */
const ADDRESS = /(?:https?:\/\/|\bwww\.|\b(?:forms\.gle|bit\.ly|lnkd\.in|tinyurl\.com|t\.me|wa\.me)\/)[^\s<>"“”]+/gi;
const APPLY_LABEL = /\b(?:apply|applying|application|register|registration|form|here|link)\b/i;
const APPLY_ADDRESS =
  /\/\/(?:forms\.gle|docs\.google\.com\/forms|forms\.office\.com|[\w-]+\.typeform\.com|airtable\.com)\b|\bapply\b|\bapplication\b/i;

const count = (text: string, character: string): number => text.split(character).length - 1;

/** Drops the full stop or bracket of the sentence, but keeps a bracket the address itself opened. */
function withoutSentenceEnd(address: string): string {
  let result = address;
  for (;;) {
    const last = result.at(-1) ?? '';
    const isStray =
      /[.,;:!?'’*_]/.test(last) ||
      (last === ')' && count(result, ')') > count(result, '(')) ||
      (last === ']' && count(result, ']') > count(result, '['));
    if (!isStray) {
      return result;
    }
    result = result.slice(0, -1);
  }
}

/** The address in its full form, or null when it is not a plain http(s) one. */
export function toWebAddress(value: string, base?: string): string | null {
  const text = value.trim();
  const whole = base === undefined && !/^https?:\/\//i.test(text) ? `https://${text}` : text;
  if (!URL.canParse(whole, base)) {
    return null;
  }
  const url = new URL(whole, base);
  const isPlain = /^https?:$/.test(url.protocol) && url.username === '' && url.password === '';
  return isPlain && url.hostname.includes('.') ? url.href : null;
}

/** Every web address that `text` shows, in full form. */
export function addressesIn(text: string): Set<string> {
  const found = [...text.matchAll(ADDRESS)].map(([match]) => toWebAddress(withoutSentenceEnd(match)));
  return new Set(found.filter((address) => address !== null));
}

/** LinkedIn sends outside links through a page of its own; the real address is in the query. */
function withoutLinkedInRedirect(address: string): string {
  const url = new URL(address);
  const target = /(?:^|\.)linkedin\.com$/.test(url.hostname) && /^\/(?:redir|safety)\//.test(url.pathname)
    ? url.searchParams.get('url')
    : null;
  return (target !== null && toWebAddress(target)) || address;
}

type PageElement = Extract<Parameters<CheerioAPI['contains']>[0], { attribs: unknown }>;

/**
 * One line for every link that may be the way to apply and whose address the text does not show.
 * `pageUrl` completes relative links; without it they are left out. A link to the page itself, such
 * as an "Apply" button that opens a form on it, is not an application link.
 */
export function applyLinkLines(
  $: CheerioAPI,
  links: readonly PageElement[],
  visibleText: string,
  pageUrl?: string,
): string[] {
  const samePage = (address: string): boolean => pageUrl !== undefined && address.split('#')[0] === pageUrl.split('#')[0];
  const seen = addressesIn(visibleText);
  const lines: string[] = [];
  for (const link of links) {
    const href = $(link).attr('href')?.trim() ?? '';
    const isWhole = /^https?:\/\//i.test(href);
    const resolved = isWhole ? toWebAddress(href) : pageUrl === undefined ? null : toWebAddress(href, pageUrl);
    if (href === '' || resolved === null) {
      continue;
    }
    const address = withoutLinkedInRedirect(resolved);
    const label = $(link).text().replace(/\s+/g, ' ').trim().slice(0, MAX_LABEL_CHARS);
    const maySayWhereToApply = APPLY_LABEL.test(label) || APPLY_ADDRESS.test(address) || addressesIn(label).size > 0;
    if (!maySayWhereToApply || address.length > MAX_LINK_CHARS || seen.has(address) || samePage(address)) {
      continue;
    }
    seen.add(address);
    lines.push(`${LINK_LINE}${label || '(no text)'} -> ${address}`);
    if (lines.length === MAX_LINKS) {
      break;
    }
  }
  return lines;
}

/** The value before the query, percent-decoded; null when the escape is malformed. */
function decodedBeforeQuery(raw: string): string | null {
  const queryAt = raw.indexOf('?');
  const withoutQuery = queryAt === -1 ? raw : raw.slice(0, queryAt);
  try {
    return decodeURIComponent(withoutQuery).trim();
  } catch {
    return null;
  }
}

/**
 * One line for each hidden mailto: or tel: link whose address the text does not show, at most five
 * in all. The address is decoded without its query, and a malformed escape is skipped.
 */
export function contactLinkLines(
  $: CheerioAPI,
  links: readonly PageElement[],
  visibleText: string,
): string[] {
  const shownEmails = wholeEmailsIn(visibleText);
  const seen = new Set<string>();
  const lines: string[] = [];
  for (const link of links) {
    const href = $(link).attr('href')?.trim() ?? '';
    const scheme = /^(mailto|tel):/i.exec(href);
    if (scheme === null) {
      continue;
    }
    const decoded = decodedBeforeQuery(href.slice(scheme[0].length));
    if (decoded === null) {
      continue;
    }
    const label = $(link).text().replace(/\s+/g, ' ').trim().slice(0, MAX_LABEL_CHARS) || '(no text)';
    let key: string;
    let line: string;
    if (scheme[1]?.toLowerCase() === 'mailto') {
      const parsed = contactEmailSchema.safeParse(decoded);
      if (!parsed.success) {
        continue;
      }
      const email = parsed.data;
      if (shownEmails.has(email)) {
        continue;
      }
      key = `email:${email}`;
      line = `${LINK_LINE}${label} -> mailto:${email}`;
    } else {
      const parsed = contactPhoneSchema.safeParse(decoded);
      if (!parsed.success) {
        continue;
      }
      const phone = parsed.data;
      if (isPhoneStated(phone, visibleText)) {
        continue;
      }
      key = `phone:${phoneDigits(phone)}`;
      line = `${LINK_LINE}${label} -> tel:${phone}`;
    }
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    lines.push(line);
    if (lines.length === MAX_CONTACT_LINKS) {
      break;
    }
  }
  return lines;
}

/** The content without the link lines: a word inside an address, such as "remote", states nothing. */
export function withoutLinkLines(content: string): string {
  return content
    .split('\n')
    .filter((line) => !line.startsWith(LINK_LINE))
    .join('\n');
}
