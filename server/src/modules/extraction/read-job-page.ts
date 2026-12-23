import { EMPTY_EXTRACTED_DATA, EXTRACTED_FIELDS_FOR_AI, hasUsefulContent, type ExtractedJobData } from './extraction.data.js';
import type { ExtractionErrorCode } from './extraction.model.js';
import { extractFromHtml, looksLikeAccessBarrier, type PageExtraction } from './extractors.js';
import { isStated } from './gemini.grounding.js';
import type { GeminiExtractor, GeminiFailureReason, JobReading } from './gemini.client.js';
import { extractFromLinkedIn } from './linkedin-extractor.js';

/**
 * Turns the HTML of a page into a draft, or says why there is none: collects the content, asks
 * Gemini, and combines its checked values with what the site itself publishes about the job. It
 * opens nothing and stores nothing, so the evaluation script can run it on saved pages.
 */

export type PageReadOutcome =
  | { ok: true; data: ExtractedJobData; dropped: readonly string[] }
  | { ok: false; code: ExtractionErrorCode };

export interface ReadPageOptions {
  /** For captured text: a post that names several jobs becomes a draft with its text as description. */
  keepLists?: boolean;
}

const GEMINI_FAILURE_CODES: Record<GeminiFailureReason, ExtractionErrorCode> = {
  AUTH: 'AI_KEY_REJECTED',
  RATE_LIMIT: 'RATE_LIMITED',
  FAILED: 'AI_UNAVAILABLE',
  NOT_CONFIGURED: 'AI_UNAVAILABLE',
};

const PLACE_MODES = new Set(['remote', 'hybrid', 'on-site', 'onsite']);

/** True when Gemini's company starts `rest` as whole words, ignoring case. */
function startsWithWords(rest: string, prefix: string): boolean {
  const start = prefix.trim().toLowerCase();
  if (start === '' || !rest.toLowerCase().startsWith(start)) {
    return false;
  }
  return !/[\p{L}\p{N}]/u.test(rest.charAt(start.length));
}

/**
 * Removes a leading code such as "ADUS-" or "100 ", which Workday puts there, when Gemini confirms
 * the name that follows or the page shows that name and never the code.
 */
function withoutCompanyCode(company: string, geminiCompany: string, visibleText: string): string {
  const [, code, rest] = /^(\d{2,5}(?= )|[A-Z]{2,5}(?=-))[ -](.+)$/.exec(company) ?? [];
  if (code === undefined || rest === undefined) {
    return company;
  }
  const [name = ''] = rest.split(/[\s,]/);
  const onlyTheNameIsShown = isStated(name, visibleText) && !isStated(code, visibleText);
  return startsWithWords(rest, geminiCompany) || onlyTheNameIsShown ? rest : company;
}

/** Adds the place modes Gemini found when the site's place wins, without repeating or overflowing. */
function withPlaceModes(siteLocation: string, geminiLocation: string): string {
  let location = siteLocation;
  for (const place of geminiLocation.split('; ').map((part) => part.trim())) {
    if (!PLACE_MODES.has(place.toLowerCase()) || isStated(place, location)) {
      continue;
    }
    const longer = `${location}; ${place}`;
    if (longer.length <= 200) {
      location = longer;
    }
  }
  return location;
}

/**
 * Copies the lines Gemini marked, starting no earlier than the visible text. A result under 200
 * characters on a page with over 1,000 characters of visible text is a mistake, not a description.
 */
function copyDescription(page: PageExtraction, lines: { firstLine: number; lastLine: number }): string | null {
  const contentLines = page.content.split('\n');
  const first = Math.max(lines.firstLine, page.visibleTextFirstLine);
  const copied = contentLines.slice(first - 1, lines.lastLine).join('\n').trim();
  if (copied === '' || (copied.length < 200 && page.visibleText.length > 1000)) {
    return null;
  }
  return copied;
}

/** The site's own job data wins. Gemini fills in what that does not state. */
export function buildDraft(page: PageExtraction, reading: JobReading | null): ExtractedJobData {
  const draft: ExtractedJobData = { ...EMPTY_EXTRACTED_DATA, ...page.jobData };
  if (reading) {
    const { fields, description, model } = reading;
    const before = { ...draft };
    const siteLocation = draft.location;
    const siteCompany = draft.company;
    for (const field of EXTRACTED_FIELDS_FOR_AI) {
      draft[field] ??= fields[field];
    }
    draft.department ??= fields.department;
    draft.experience = fields.experience ?? draft.experience;
    draft.salary = fields.salary ?? draft.salary;
    if (siteLocation !== null && fields.location !== null) {
      draft.location = withPlaceModes(siteLocation, fields.location);
    }
    if (siteCompany !== null && fields.company !== null) {
      draft.company = withoutCompanyCode(siteCompany, fields.company, page.visibleText);
    }
    draft.closingDate ??= fields.closingDate;
    if (draft.skills.length === 0 && fields.skills.length > 0) {
      draft.skills = fields.skills;
    }
    if (fields.contactEmails.length > 0) {
      draft.contactEmails = fields.contactEmails;
    }
    if (fields.contactPhones.length > 0) {
      draft.contactPhones = fields.contactPhones;
    }
    draft.description ??= description && copyDescription(page, description);

    const keys = Object.keys(draft) as (keyof ExtractedJobData)[];
    if (keys.some((key) => draft[key] !== before[key])) {
      draft.usedAi = true;
      draft.aiModel = model;
    }
  }
  draft.description ??= page.visibleText || null;
  return draft;
}

export async function readPageContent(
  page: PageExtraction,
  ai: GeminiExtractor,
  options: ReadPageOptions = {},
): Promise<PageReadOutcome> {
  if (page.content === '') {
    return { ok: false, code: 'NOTHING_EXTRACTED' };
  }

  const result = await ai.extract(page.content);
  if (result.ok && result.reading.pageKind === 'ONE_JOB') {
    const data = buildDraft(page, result.reading);
    return hasUsefulContent(data)
      ? { ok: true, data, dropped: result.reading.dropped }
      : { ok: false, code: 'NOTHING_EXTRACTED' };
  }
  // The site names one job, so the page is about it, whatever Gemini answered or did not answer.
  if (page.jobData && page.jobData.title !== null) {
    return { ok: true, data: buildDraft(page, null), dropped: [] };
  }
  if (!result.ok) {
    return { ok: false, code: GEMINI_FAILURE_CODES[result.reason] };
  }
  if (options.keepLists === true && result.reading.pageKind === 'JOB_LIST') {
    const data: ExtractedJobData = {
      ...EMPTY_EXTRACTED_DATA,
      description: page.visibleText || null,
    };
    return { ok: true, data, dropped: [] };
  }
  return { ok: false, code: result.reading.pageKind === 'JOB_LIST' ? 'JOB_LIST' : 'NOTHING_EXTRACTED' };
}

export async function readJobPage(input: {
  html: string;
  /** Where the page was found, to complete its relative links. */
  url?: string;
  isLinkedIn: boolean;
  ai: GeminiExtractor;
}): Promise<PageReadOutcome> {
  const { html, url, isLinkedIn, ai } = input;
  let page: PageExtraction | null;
  try {
    page = isLinkedIn ? extractFromLinkedIn(html) : extractFromHtml(html, url);
    if (!page || (!isLinkedIn && looksLikeAccessBarrier(html, page))) {
      return { ok: false, code: 'ACCESS_RESTRICTED' };
    }
  } catch (error) {
    if (error instanceof RangeError) {
      return { ok: false, code: 'UNSUPPORTED_CONTENT' };
    }
    throw error;
  }
  return readPageContent(page, ai);
}
