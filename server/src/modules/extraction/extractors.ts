import * as cheerio from 'cheerio';
import type { CheerioAPI } from 'cheerio';
import { EMPTY_EXTRACTED_DATA, type ExtractedJobData } from './extraction.data.js';

/** What the extractors found, plus the cleaned page text a language model may be shown. */
export interface ExtractionResult {
  data: ExtractedJobData;
  /**
   * Visible page text, whitespace-collapsed and capped, after the JSON-LD description when the
   * page does not show it. Never contains markup.
   */
  pageText: string;
  /** True when the page carried schema.org `JobPosting` data. */
  hasJobPosting: boolean;
}

export const MAX_PAGE_TEXT_CHARS = 20_000;
const MAX_HTML_CHARS = 2_000_000;
const MIN_DESCRIPTION_CHARS = 80;
const NOISE_SELECTOR = 'script, style, noscript, template, svg, iframe, nav, footer, header, form, aside, [hidden]';

type Json = unknown;
type JsonObject = Record<string, Json>;

function isObject(value: Json): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Plain text only: control characters removed, whitespace collapsed, empty becomes null. */
export function clean(value: Json, maxLength: number): string | null {
  if (typeof value !== 'string' && typeof value !== 'number') {
    return null;
  }
  // eslint-disable-next-line no-control-regex -- stripping control characters is the point
  const text = String(value).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim();
  return text === '' ? null : text.slice(0, maxLength);
}

const BLOCK_TAGS = 'p, div, li, ul, ol, h1, h2, h3, h4, h5, h6, tr, section, article, br';

/** Turns an HTML fragment into readable plain text, keeping paragraph and list breaks. */
export function htmlToText(html: string): string {
  const $ = cheerio.load(`<body>${html}</body>`);
  $(NOISE_SELECTOR).remove();
  $(BLOCK_TAGS).each((_index, element) => {
    $(element).append('\n');
  });
  return normalizeText($('body').text());
}

function normalizeText(text: string): string {
  return text
    // eslint-disable-next-line no-control-regex -- stripping control characters is the point
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/[ \t\u00A0]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// --- JSON-LD ---------------------------------------------------------------------------------

function collectJsonLdNodes(value: Json, into: JsonObject[], depth = 0): void {
  if (depth > 5) {
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item) => collectJsonLdNodes(item, into, depth + 1));
  } else if (isObject(value)) {
    into.push(value);
    collectJsonLdNodes(value['@graph'], into, depth + 1);
  }
}

function isJobPosting(node: JsonObject): boolean {
  const type = node['@type'];
  return Array.isArray(type) ? type.includes('JobPosting') : type === 'JobPosting';
}

function findJobPosting($: CheerioAPI): JsonObject | null {
  const nodes: JsonObject[] = [];
  $('script[type="application/ld+json"]').each((_index, element) => {
    try {
      collectJsonLdNodes(JSON.parse($(element).text()) as Json, nodes);
    } catch {
      // Malformed JSON-LD is common on real pages; the other extractors still run.
    }
  });
  return nodes.find(isJobPosting) ?? null;
}

function asList(value: Json): Json[] {
  return Array.isArray(value) ? value : value === undefined || value === null ? [] : [value];
}

function nameOf(value: Json, maxLength: number): string | null {
  return isObject(value) ? clean(value['name'], maxLength) : clean(value, maxLength);
}

function formatAddress(address: Json): string | null {
  if (typeof address === 'string') {
    return clean(address, 200);
  }
  if (!isObject(address)) {
    return null;
  }
  const parts = [address['addressLocality'], address['addressRegion'], nameOf(address['addressCountry'], 100)]
    .map((part) => clean(part, 100))
    .filter((part): part is string => part !== null);
  return parts.length > 0 ? parts.join(', ') : null;
}

function jsonLdLocation(posting: JsonObject): string | null {
  const places = asList(posting['jobLocation'])
    .map((place) => (isObject(place) ? formatAddress(place['address']) : formatAddress(place)))
    .filter((place): place is string => place !== null);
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

function jsonLdEmploymentType(posting: JsonObject): string | null {
  const types = asList(posting['employmentType'])
    .map((type) => clean(type, 50))
    .filter((type): type is string => type !== null)
    .map((type) => EMPLOYMENT_TYPES[type.toUpperCase()] ?? type);
  return types.length > 0 ? types.join(', ').slice(0, 100) : null;
}

function finiteNumber(value: Json): number | null {
  const number = typeof value === 'string' ? Number(value) : value;
  return typeof number === 'number' && Number.isFinite(number) ? number : null;
}

function jsonLdSalary(posting: JsonObject): string | null {
  const base = posting['baseSalary'];
  if (!isObject(base)) {
    return null;
  }
  const currency = clean(base['currency'], 10);
  const value = base['value'];
  const amount = isObject(value) ? value : { value };
  const min = finiteNumber(amount['minValue']);
  const max = finiteNumber(amount['maxValue']);
  const single = finiteNumber(amount['value']);
  const unit = clean(isObject(value) ? value['unitText'] : null, 20);

  let range: string | null = null;
  if (min !== null && max !== null) {
    range = `${min}–${max}`;
  } else if (single !== null || min !== null || max !== null) {
    range = String(single ?? min ?? max);
  }
  if (range === null) {
    return null;
  }
  return [currency, range, unit ? `per ${unit.toLowerCase()}` : null].filter(Boolean).join(' ');
}

function jsonLdExperience(posting: JsonObject): string | null {
  const requirements = posting['experienceRequirements'];
  if (isObject(requirements)) {
    const months = finiteNumber(requirements['monthsOfExperience']);
    return months === null ? null : months % 12 === 0 ? `${months / 12} years` : `${months} months`;
  }
  return clean(requirements, 200);
}

function jsonLdSkills(posting: JsonObject): string[] {
  const raw = posting['skills'];
  const items = typeof raw === 'string' ? raw.split(/[,;\n]/) : asList(raw).map((item) => nameOf(item, 50));
  const seen = new Set<string>();
  const skills: string[] = [];
  for (const item of items) {
    const skill = clean(item, 50);
    if (skill && !seen.has(skill.toLowerCase())) {
      seen.add(skill.toLowerCase());
      skills.push(skill);
    }
  }
  return skills.slice(0, 30);
}

function toIsoDate(value: Json): string | null {
  const text = clean(value, 40);
  if (!text) {
    return null;
  }
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
}

function jsonLdDescription(posting: JsonObject): string | null {
  const raw = posting['description'];
  if (typeof raw !== 'string') {
    return null;
  }
  let text = htmlToText(raw);
  // Some sites escape the markup inside the JSON string, so it arrives as literal tags.
  if (/<\/?[a-z][^>]*>/i.test(text)) {
    text = htmlToText(text);
  }
  return text === '' ? null : text.slice(0, 20000);
}

function fromJobPosting(posting: JsonObject): Partial<ExtractedJobData> {
  return {
    title: clean(posting['title'] ?? posting['name'], 200),
    company: nameOf(posting['hiringOrganization'], 200),
    description: jsonLdDescription(posting),
    location: jsonLdLocation(posting),
    employmentType: jsonLdEmploymentType(posting),
    experience: jsonLdExperience(posting),
    salary: jsonLdSalary(posting),
    skills: jsonLdSkills(posting),
    closingDate: toIsoDate(posting['validThrough']),
  };
}

// --- page metadata and DOM -------------------------------------------------------------------

function metaContent($: CheerioAPI, selector: string): string | null {
  return clean($(selector).first().attr('content'), 500);
}

function visibleText($: CheerioAPI): string {
  const $body = $('main, [role="main"], article').first();
  const root = ($body.length > 0 ? $body : $('body')).clone();
  root.find(NOISE_SELECTOR).remove();
  root.find(BLOCK_TAGS).each((_index, element) => {
    $(element).append('\n');
  });
  return normalizeText(root.text());
}

function pickTitle($: CheerioAPI): string | null {
  return (
    clean($('h1').first().text(), 200) ??
    clean(metaContent($, 'meta[property="og:title"]'), 200) ??
    clean($('title').first().text(), 200)
  );
}

/** The text a language model reads: some sites give the full description only in their JSON-LD. */
function withDescription(description: string | null | undefined, visible: string): string {
  const flat = (text: string): string => text.replace(/\s+/g, ' ').trim();
  if (!description || flat(visible).includes(flat(description))) {
    return visible;
  }
  return `${description}\n\n${visible}`.trim().slice(0, MAX_PAGE_TEXT_CHARS);
}

/**
 * Reads job details out of a page's HTML. Precedence: schema.org JobPosting, then page metadata
 * and visible text. A value the page does not state is null; nothing is guessed.
 */
export function extractFromHtml(html: string): ExtractionResult {
  const $ = cheerio.load(html.slice(0, MAX_HTML_CHARS));
  const posting = findJobPosting($);
  const structured = posting ? fromJobPosting(posting) : {};

  const visible = visibleText($).slice(0, MAX_PAGE_TEXT_CHARS);
  const metaDescription = clean(
    metaContent($, 'meta[property="og:description"]') ?? metaContent($, 'meta[name="description"]'),
    20000,
  );
  const domDescription = visible.length >= MIN_DESCRIPTION_CHARS ? visible.slice(0, 20000) : metaDescription;

  const data: ExtractedJobData = {
    ...EMPTY_EXTRACTED_DATA,
    title: structured.title ?? pickTitle($),
    company: structured.company ?? null,
    description: structured.description ?? domDescription,
    location: structured.location ?? null,
    employmentType: structured.employmentType ?? null,
    experience: structured.experience ?? null,
    salary: structured.salary ?? null,
    skills: structured.skills ?? [],
    closingDate: structured.closingDate ?? null,
  };
  return { data, pageText: withDescription(structured.description, visible), hasJobPosting: posting !== null };
}

// --- access barriers -----------------------------------------------------------------------

const CAPTCHA_MARKERS = /g-recaptcha|h-captcha|hcaptcha\.com|cf-challenge|challenge-platform|captcha-delivery|px-captcha/i;
const CHALLENGE_TITLES = /^\s*(just a moment|attention required|access denied|verify you are human|are you a robot)/i;

/**
 * Detects a CAPTCHA, bot challenge or login wall. The task then fails with ACCESS_RESTRICTED:
 * JobVault never tries to get past these. A page with real JobPosting data is never a barrier.
 */
export function looksLikeAccessBarrier(html: string, hasJobPosting: boolean): boolean {
  if (hasJobPosting) {
    return false;
  }
  const $ = cheerio.load(html.slice(0, MAX_HTML_CHARS));
  if (CAPTCHA_MARKERS.test(html) || CHALLENGE_TITLES.test($('title').first().text())) {
    return true;
  }
  const hasPasswordField = $('input[type="password"]').length > 0;
  return hasPasswordField && visibleText($).length < 1500;
}
