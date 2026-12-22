import { contactEmailSchema, phoneDigits } from '../jobs/job-contacts.js';

/**
 * Decides whether a posting's text explicitly states a value the model returned
 * (docs/DECISIONS.md AA6). Both checks are exact: a value that is only similar, implied or part of
 * a longer word or number is not stated. When in doubt the answer is no, and the field stays empty.
 */

/** Styled letters and digits, such as 𝐅, ℎ or Ｆ, that posts use for emphasis. */
const STYLED_CHARACTER = /[\u2100-\u214F\uFF01-\uFF5E\u{1D400}-\u{1D7FF}]/gu;

function withPlainCharacters(text: string): string {
  return text.normalize('NFC').replace(STYLED_CHARACTER, (character) => {
    const plain = character.normalize('NFKC');
    return [...plain].length === 1 ? plain : character;
  });
}

/**
 * Text for comparison only. NFKC is applied to styled characters that stand for exactly one plain
 * one. Normalizing everything would change what the text says: "₹50¹" would become "₹501".
 */
export function comparable(text: string): string {
  return withPlainCharacters(text)
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

// Scripts written without spaces have no word boundary to check.
const WORD = String.raw`(?:(?![\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Thai}])[\p{L}\p{M}\p{N}])`;
const STARTS_WITH_WORD = new RegExp(`^${WORD}`, 'u');
const ENDS_WITH_WORD = new RegExp(`${WORD}$`, 'u');
/** The word goes on: "java|script", "c|++", "c|#", "node|.js". */
const WORD_CONTINUES = new RegExp(String.raw`^(?:${WORD}|\+\+|#|\+(?!\p{L})|\.\p{L})`, 'u');
/** The word began earlier: "type|script", "node.|js". */
const WORD_BEGAN = new RegExp(String.raw`(?:${WORD}|[\p{L}\p{N}]\.)$`, 'u');
/** The value is the tail of a decimal or a range: "2.|3 years", "2-|3 years", "2 to |3 years". */
const NUMBER_BEGAN = /\d(?:[.,]|\s*[-–—]\s*|\s+to\s+)$/u;
/** The value is the head of a longer number or a range: "10|,000", "3|-5", "₹5| to ₹8". */
const NUMBER_CONTINUES = /^(?:[.,]\d|\s*[-–—]\s*\p{Sc}?\s*\d|\s+to\s+\p{Sc}?\s*\d)/u;

function isWholeMatch(before: string, value: string, after: string): boolean {
  if (STARTS_WITH_WORD.test(value) && WORD_BEGAN.test(before)) {
    return false;
  }
  if (ENDS_WITH_WORD.test(value) && WORD_CONTINUES.test(after)) {
    return false;
  }
  if (/^\p{Sc}?\s*\d/u.test(value) && NUMBER_BEGAN.test(before)) {
    return false;
  }
  return !(/\d$/.test(value) && NUMBER_CONTINUES.test(after));
}

/** Not an email character for splitting a page into whole-email runs; one simple class only. */
const NOT_EMAIL_CHAR = /[^\p{L}\p{N}._%+'@-]+/u;

/** Every whole email on the page, comparing styled letters and case through `comparable`. */
export function wholeEmailsIn(text: string): Set<string> {
  const emails = new Set<string>();
  for (const run of comparable(text).split(NOT_EMAIL_CHAR)) {
    if (!run.includes('@')) {
      continue;
    }
    const candidate = run.replace(/^[.'-]+/, '').replace(/[.'_-]+$/, '');
    const parsed = contactEmailSchema.safeParse(candidate);
    if (parsed.success) {
      emails.add(parsed.data);
    }
  }
  return emails;
}

const PHONE_SEPARATOR = '[ \\u00A0().\\-]{0,3}';

/**
 * True when the phone's digits appear on one line, separated by at most three allowed characters.
 * Styled digits, such as 𝟗𝟖, count as plain ones.
 */
export function isPhoneStated(phone: string, text: string): boolean {
  const digits = phoneDigits(phone);
  if (digits.length === 0) {
    return false;
  }
  const pattern = new RegExp(
    `(?<![0-9])${[...digits].join(PHONE_SEPARATOR)}(?![0-9])`,
    'u',
  );
  return text.split('\n').some((line) => pattern.test(withPlainCharacters(line)));
}

/** True when `text` contains `value` as whole words and whole numbers, ignoring case and spacing. */
export function isStated(value: string, text: string): boolean {
  const needle = comparable(value);
  if (!/[\p{L}\p{N}]/u.test(needle)) {
    return false;
  }
  const haystack = comparable(text);
  for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, at + 1)) {
    // A few characters either side are enough to see a longer word, number or range.
    const before = haystack.slice(Math.max(0, at - 12), at);
    const after = haystack.slice(at + needle.length, at + needle.length + 12);
    if (isWholeMatch(before, needle, after)) {
      return true;
    }
  }
  return false;
}

const MONTHS = [
  'jan(?:uary)?', 'feb(?:ruary)?', 'mar(?:ch)?', 'apr(?:il)?', 'may', 'june?',
  'july?', 'aug(?:ust)?', 'sept?(?:ember)?', 'oct(?:ober)?', 'nov(?:ember)?', 'dec(?:ember)?',
];

/**
 * True when `text` states the whole date `isoDate` (YYYY-MM-DD): day, month and year together. A
 * date without a year does not count, nor does one that could be read two ways, like 05/01/2027.
 */
export function isDateStated(isoDate: string, text: string): boolean {
  const [year = 0, month = 0, day = 0] = isoDate.split('-').map(Number);
  const name = `${MONTHS[month - 1]}\\.?`;
  const nth = `0?${day}(?:st|nd|rd|th)?`;
  const [d, m] = [`0?${day}`, `0?${month}`];
  const forms = [
    `${year}(?<sep>[-/.])${m}\\k<sep>${d}`,
    `${nth}(?:\\s+of)?[\\s-]*${name},?[\\s-]*${year}`,
    `${name}\\s*${nth}(?:,\\s*|\\s+)${year}`,
  ];
  const shortYear = String(year % 100).padStart(2, '0');
  const apostrophe = "['’]";
  forms.push(
    `${nth}(?:\\s+of)?[\\s-]*${name},?\\s*${apostrophe}\\s*${shortYear}`,
    `${name}\\s*${nth}(?:,\\s*|\\s+)${apostrophe}\\s*${shortYear}`,
  );
  if (day > 12 || day === month) {
    forms.push(`${d}(?<sep>[-/.])${m}\\k<sep>${year}`, `${m}(?<sep>[-/.])${d}\\k<sep>${year}`);
  }
  const haystack = comparable(text);
  return forms.some((form) => new RegExp(`(?<![\\p{L}\\p{N}])${form}(?!\\d)`, 'u').test(haystack));
}
