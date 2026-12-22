import type { CheerioAPI } from 'cheerio';
import type { ExtractedJobData } from './extraction.data.js';
import { clean, htmlToText } from './page-text.js';

/**
 * Reads what a site itself publishes about a job: schema.org JobPosting data in JSON-LD. Real pages
 * publish it with small errors, so those are repaired. A value that is not stated is null; nothing
 * is guessed.
 */
export type SiteJobData = Omit<
  ExtractedJobData,
  'applicationUrl' | 'usedAi' | 'aiModel' | 'department' | 'contactEmails' | 'contactPhones'
>;

type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// --- finding the posting ---------------------------------------------------------------------------

const JSON_STRING_OR_LAST_COMMA = /"[^"\\]*(?:\\.[^"\\]*)*"|,(?=\s*[}\]])/gs;

/** Raw line breaks inside strings and commas before a closing bracket are common, and not JSON. */
function repairJson(raw: string): string {
  return raw.replace(JSON_STRING_OR_LAST_COMMA, (token) =>
    // eslint-disable-next-line no-control-regex -- control characters are what must be escaped
    token === ',' ? '' : token.replace(/[\u0000-\u001F]/g, (character) => JSON.stringify(character).slice(1, -1)),
  );
}

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    try {
      return JSON.parse(repairJson(raw));
    } catch {
      return null; // Beyond repair: the page is read without it.
    }
  }
}

function collectNodes(value: unknown, into: JsonObject[], depth = 0): void {
  if (depth > 5) {
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item) => collectNodes(item, into, depth + 1));
  } else if (isObject(value)) {
    into.push(value);
    collectNodes(value['@graph'], into, depth + 1);
    collectNodes(value['mainEntity'], into, depth + 1);
  }
}

const JOB_POSTING_TYPE = /^(?:https?:\/\/(?:www\.)?schema\.org\/)?JobPosting$/;

function isJobPosting(node: JsonObject): boolean {
  return asList(node['@type']).some((type) => typeof type === 'string' && JOB_POSTING_TYPE.test(type));
}

const comparable = (text: string): string => text.toLowerCase().replace(/\s+/g, ' ').trim();

/** Whether a heading or page title is about this job title: "Acme - Backend Engineer | Careers". */
function names(heading: string, title: string): boolean {
  const literal = comparable(title).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const before = String.raw`(?:^|[|–—:•·@]\s*|\s-\s*|\b(?:for|hiring)\s+)`;
  const after = String.raw`(?:$|\s*[|–—:•·@(]|\s*-\s|\s+(?:at|in|job|internship)\b)`;
  return new RegExp(`${before}${literal}${after}`, 'u').test(comparable(heading));
}

/** With several postings, such as similar jobs, only the one the page is about counts. */
function findPosting($: CheerioAPI, headings: readonly string[]): JsonObject | null {
  const nodes: JsonObject[] = [];
  $('script[type="application/ld+json"]').each((_index, element) => {
    collectNodes(parseJson($(element).text()), nodes);
  });
  const postings = nodes.filter(isJobPosting);
  if (postings.length <= 1) {
    return postings[0] ?? null;
  }
  const byLongestTitle = postings
    .map((posting) => ({ posting, title: titleOf(posting) ?? '' }))
    .filter(({ title }) => title !== '')
    .sort((a, b) => b.title.length - a.title.length);
  for (const heading of headings) {
    const match = byLongestTitle.find(({ title }) => names(heading, title));
    if (match) {
      return match.posting;
    }
  }
  return null;
}

// --- reading its values ----------------------------------------------------------------------------

function asList(value: unknown): unknown[] {
  return Array.isArray(value) ? value : value === undefined || value === null ? [] : [value];
}

const SAYS_NOTHING = /^(?:-|--|na|n\/a|null|none|not specified|not disclosed|not mentioned|not available)\.?$/i;

/** True when a value only says that there is nothing to tell. */
function isPlaceholder(value: string): boolean {
  return SAYS_NOTHING.test(value);
}

/** True when `part` appears inside `text` as whole words, ignoring case. */
function containsWholeWords(text: string, part: string): boolean {
  const escaped = part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'iu').test(text);
}

/** Plain text without markup: sites leave codes such as `&amp;`, or whole tags, inside values. */
function plain(value: unknown, maxLength: number): string | null {
  const text = clean(typeof value === 'string' && /[&<]/.test(value) ? htmlToText(value) : value, maxLength);
  return text !== null && isPlaceholder(text) ? null : text;
}

function nameOf(value: unknown, maxLength: number): string | null {
  return plain(isObject(value) ? value['name'] : value, maxLength);
}

function titleOf(posting: JsonObject): string | null {
  return plain(posting['title'] ?? posting['name'], 200);
}

function formatAddress(address: unknown): string | null {
  if (!isObject(address)) {
    return plain(address, 200);
  }
  const parts: string[] = [];
  for (const raw of [address['addressLocality'], address['addressRegion'], address['addressCountry']]) {
    const part = asList(raw)
      .map((item) => nameOf(item, 100))
      .filter((item): item is string => item !== null)
      .join(', ');
    if (part === '' || parts.some((earlier) => containsWholeWords(earlier, part))) {
      continue;
    }
    parts.push(part);
  }
  return parts.length > 0 ? parts.join(', ') : null;
}

function locationOf(posting: JsonObject): string | null {
  const places = asList(posting['jobLocation'])
    .map((place) => formatAddress(isObject(place) ? place['address'] : place))
    .filter((place) => place !== null);
  if (posting['jobLocationType'] === 'TELECOMMUTE') {
    places.push('Remote');
  }
  return places.length > 0 ? places.join('; ').slice(0, 200) : null;
}

const EMPLOYMENT_TYPES: Record<string, string> = {
  FULL_TIME: 'Full-time',
  PART_TIME: 'Part-time',
  CONTRACTOR: 'Contract',
  TEMPORARY: 'Temporary',
  INTERN: 'Internship',
  VOLUNTEER: 'Volunteer',
  PER_DIEM: 'Per diem',
  OTHER: 'Other',
};

function employmentTypeOf(posting: JsonObject): string | null {
  const types = asList(posting['employmentType'])
    .map((type) => plain(type, 50))
    .filter((type) => type !== null)
    .map((type) => EMPLOYMENT_TYPES[type.toUpperCase()] ?? type);
  return types.length > 0 ? types.join(', ').slice(0, 100) : null;
}

function finiteNumber(value: unknown): number | null {
  const number = typeof value === 'string' ? Number(value) : value;
  return typeof number === 'number' && Number.isFinite(number) ? number : null;
}

function salaryOf(posting: JsonObject): string | null {
  const base = posting['baseSalary'];
  if (!isObject(base)) {
    return null;
  }
  const currency = plain(base['currency'], 10);
  const value = base['value'];
  const amount = isObject(value) ? value : { value };
  const min = finiteNumber(amount['minValue']);
  const max = finiteNumber(amount['maxValue']);
  const single = finiteNumber(amount['value']);
  if (!min && !max && !single) {
    return null; // Not stated, or 0, which sites publish when they do not want to say.
  }
  const range = min !== null && max !== null && min !== max ? `${min}–${max}` : String(single ?? min ?? max);
  const unit = plain(isObject(value) ? value['unitText'] : null, 20);
  return [currency, range, unit ? `per ${unit.toLowerCase()}` : null].filter(Boolean).join(' ');
}

function experienceOf(posting: JsonObject): string | null {
  const requirements = posting['experienceRequirements'];
  if (isObject(requirements)) {
    const months = finiteNumber(requirements['monthsOfExperience']);
    return months === null ? null : months % 12 === 0 ? `${months / 12} years` : `${months} months`;
  }
  const text = plain(requirements, 200);
  if (text === null || /^no requirements\.?$/i.test(text)) {
    return null;
  }
  return text;
}

function skillsOf(posting: JsonObject): string[] {
  const raw = posting['skills'];
  const items = typeof raw === 'string' ? htmlToText(raw).split(/[,;\n]/) : asList(raw).map((item) => nameOf(item, 50));
  const seen = new Set<string>();
  const skills: string[] = [];
  for (const item of items) {
    const skill = clean(item, 50);
    if (skill && !isPlaceholder(skill) && !seen.has(skill.toLowerCase())) {
      seen.add(skill.toLowerCase());
      skills.push(skill);
    }
  }
  return skills.slice(0, 30);
}

// --- dates -----------------------------------------------------------------------------------------

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const YEAR_FIRST = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/;
const YEAR_LAST = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})(?!\d)/;
const DAY_THEN_MONTH = /\b(\d{1,2})(?:st|nd|rd|th)?[\s-]+([a-z]{3})[a-z]*\.?,?[\s-]+(\d{4})\b/i;
const MONTH_THEN_DAY = /\b([a-z]{3})[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/i;

/** `YYYY-MM-DD`, or null when there is no such day. */
function calendarDay(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  const exists = date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  return exists ? date.toISOString().slice(0, 10) : null;
}

/**
 * The calendar day as written, whatever the time or time zone after it. A date that can be read two
 * ways, such as 05/01/2027, is null.
 */
function readDay(value: unknown): string | null {
  const text = plain(value, 60) ?? '';
  const [, year, month, day] = YEAR_FIRST.exec(text) ?? [];
  if (year) {
    return calendarDay(Number(year), Number(month), Number(day));
  }
  const [, first, second, lastYear] = YEAR_LAST.exec(text) ?? [];
  if (lastYear) {
    const [a, b] = [Number(first), Number(second)];
    if (a <= 12 && b <= 12 && a !== b) {
      return null;
    }
    return a > 12 ? calendarDay(Number(lastYear), b, a) : calendarDay(Number(lastYear), a, b);
  }
  const dayFirst = DAY_THEN_MONTH.exec(text);
  const monthFirst = MONTH_THEN_DAY.exec(text);
  const [name, nth, namedYear] = dayFirst
    ? [dayFirst[2], dayFirst[1], dayFirst[3]]
    : [monthFirst?.[1], monthFirst?.[2], monthFirst?.[3]];
  const named = MONTHS.indexOf((name ?? '').toLowerCase());
  return named === -1 ? null : calendarDay(Number(namedYear), named + 1, Number(nth));
}

function descriptionOf(posting: JsonObject): string | null {
  const raw = posting['description'];
  if (typeof raw !== 'string') {
    return null;
  }
  // Lever publishes line breaks as a backslash and an "n".
  let text = htmlToText(raw.replaceAll('\\n', '\n'));
  // Some sites escape the markup inside the JSON string, so it arrives as literal tags.
  if (/<\/?[a-z][^>]*>/i.test(text)) {
    text = htmlToText(text);
  }
  return text === '' || isPlaceholder(text) ? null : text.slice(0, 20000);
}

/**
 * The job data of the posting this page is about, or null. `headings` are the page's titles and main
 * headings, most telling first: they decide which posting that is when there are several.
 */
export function findSiteJobData($: CheerioAPI, headings: readonly string[]): SiteJobData | null {
  const posting = findPosting($, headings);
  return posting === null
    ? null
    : {
        title: titleOf(posting),
        company: nameOf(posting['hiringOrganization'], 200),
        description: descriptionOf(posting),
        location: locationOf(posting),
        employmentType: employmentTypeOf(posting),
        experience: experienceOf(posting),
        salary: salaryOf(posting),
        // Schema.org has no field for it.
        internshipDuration: null,
        skills: skillsOf(posting),
        closingDate: readDay(posting['validThrough']),
      };
}
