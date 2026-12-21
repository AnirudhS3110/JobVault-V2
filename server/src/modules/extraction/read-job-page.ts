import { EMPTY_EXTRACTED_DATA, EXTRACTED_FIELDS_FOR_AI, hasUsefulContent, type ExtractedJobData } from './extraction.data.js';
import type { ExtractionErrorCode } from './extraction.model.js';
import { extractFromHtml, looksLikeAccessBarrier, type PageExtraction } from './extractors.js';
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

const GEMINI_FAILURE_CODES: Record<GeminiFailureReason, ExtractionErrorCode> = {
  AUTH: 'AI_KEY_REJECTED',
  RATE_LIMIT: 'RATE_LIMITED',
  FAILED: 'AI_UNAVAILABLE',
  NOT_CONFIGURED: 'AI_UNAVAILABLE',
};

/** Finds the words of a mark in order, whatever the spacing and line breaks between them. */
function findMark(text: string, mark: string, from = 0): { start: number; end: number } | null {
  const words = mark.trim().split(/\s+/).map((word) => word.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&'));
  const pattern = new RegExp(words.join('\\s+'), 'giu');
  pattern.lastIndex = from;
  const match = pattern.exec(text);
  return match ? { start: match.index, end: pattern.lastIndex } : null;
}

/** The part of the page between the marks, copied from the page. Null when either is not there. */
function cutDescription(text: string, marks: { start: string; end: string }): string | null {
  const first = findMark(text, marks.start);
  const last = first && findMark(text, marks.end, first.start);
  return first && last ? text.slice(first.start, last.end) : null;
}

/** The site's own job data wins. Gemini fills in what that does not state. */
export function buildDraft(page: PageExtraction, reading: JobReading | null): ExtractedJobData {
  const draft: ExtractedJobData = { ...EMPTY_EXTRACTED_DATA, ...page.jobData };
  if (reading) {
    const { fields, description, model } = reading;
    const before = { ...draft };
    for (const field of EXTRACTED_FIELDS_FOR_AI) {
      draft[field] ??= fields[field];
    }
    draft.closingDate ??= fields.closingDate;
    if (draft.skills.length === 0 && fields.skills.length > 0) {
      draft.skills = fields.skills;
    }
    draft.description ??= description && cutDescription(page.visibleText, description);

    const keys = Object.keys(draft) as (keyof ExtractedJobData)[];
    if (keys.some((key) => draft[key] !== before[key])) {
      draft.usedAi = true;
      draft.aiModel = model;
    }
  }
  draft.description ??= page.visibleText || null;
  return draft;
}

export async function readJobPage(input: {
  html: string;
  isLinkedIn: boolean;
  ai: GeminiExtractor;
}): Promise<PageReadOutcome> {
  const { html, isLinkedIn, ai } = input;
  let page: PageExtraction | null;
  try {
    page = isLinkedIn ? extractFromLinkedIn(html) : extractFromHtml(html);
    if (!page || (!isLinkedIn && looksLikeAccessBarrier(html, page))) {
      return { ok: false, code: 'ACCESS_RESTRICTED' };
    }
  } catch (error) {
    if (error instanceof RangeError) {
      return { ok: false, code: 'UNSUPPORTED_CONTENT' };
    }
    throw error;
  }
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
  return { ok: false, code: result.reading.pageKind === 'JOB_LIST' ? 'JOB_LIST' : 'NOTHING_EXTRACTED' };
}
