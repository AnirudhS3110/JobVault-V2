import * as cheerio from 'cheerio';
import type { CheerioAPI } from 'cheerio';
import { findSiteJobData, type SiteJobData } from './job-data.js';
import { applyLinkLines, contactLinkLines } from './page-links.js';
import { clean, readVisiblePage, type Heading } from './page-text.js';

/** What a page says, collected for the language model and for the checks on its answer. */
export interface PageExtraction {
  /** What the site itself publishes about the job, or null. */
  jobData: SiteJobData | null;
  /** What Gemini reads and what every value is checked against. At most MAX_PAGE_TEXT_CHARS. */
  content: string;
  /** The visible text alone: the description is cut from it. */
  visibleText: string;
  /** 1-based line number in `content` where `visibleText` begins. */
  visibleTextFirstLine: number;
}

export const MAX_PAGE_TEXT_CHARS = 20_000;
export const MAX_HTML_CHARS = 2_000_000;
const MAX_HEADINGS = 10;

// --- the content -----------------------------------------------------------------------------------

function jobDataLines(jobData: SiteJobData): string[] {
  const values: [string, string | null][] = [
    ['title', jobData.title],
    ['company', jobData.company],
    ['location', jobData.location],
    ['employment type', jobData.employmentType],
    ['skills', jobData.skills.join(', ') || null],
    ['closing date', jobData.closingDate],
  ];
  return values.filter(([, value]) => value !== null).map(([name, value]) => `Job data - ${name}: ${value}`);
}

const words = (text: string): string => ` ${text.toLowerCase().replace(/[^\p{L}\p{N}+#]+/gu, ' ').trim()} `;

/** The sentences of a description that the page does not show, whatever their order and spacing. */
function notShown(description: string, visibleText: string): string {
  const shown = words(visibleText);
  return description
    .split(/\n+|(?<=[.!?])\s+/)
    .filter((sentence) => /[\p{L}\p{N}]/u.test(sentence) && !shown.includes(words(sentence)))
    .join('\n');
}

/** Puts the facts first and the text last. Some sites give the full description only in their job data. */
export function buildPageContent(
  facts: readonly string[],
  jobData: SiteJobData | null,
  visibleText: string,
): { content: string; visibleTextFirstLine: number } {
  const lines = [...facts, ...(jobData ? jobDataLines(jobData) : [])];
  const description = notShown(jobData?.description ?? '', visibleText);
  if (description !== '') {
    const room = MAX_PAGE_TEXT_CHARS - lines.join('\n').length;
    // Half each when both are long: the visible text can hold facts that the job data lacks.
    lines.push(`Job data - description: ${description.slice(0, Math.max(room / 2, room - visibleText.length))}`);
  }
  const prefix = lines.join('\n');
  const content = [prefix, visibleText].filter((part) => part !== '').join('\n\n').slice(0, MAX_PAGE_TEXT_CHARS);
  const visibleTextFirstLine =
    prefix === '' ? 1 : visibleText === '' ? content.split('\n').length + 1 : prefix.split('\n').length + 2;
  return { content, visibleTextFirstLine };
}

function metaContent($: CheerioAPI, property: string): string | null {
  return clean($(`meta[property="${property}"]`).first().attr('content'), 300);
}

/** The page's own names for itself, without repeats. */
function pageTitles($: CheerioAPI): string[] {
  const titles = [clean($('title').first().text(), 300), metaContent($, 'og:title')];
  return [...new Set(titles.filter((title) => title !== null))];
}

/** The headings that can name the job: the `h1`s, or the highest level the page uses. */
function mainHeadings(headings: readonly Heading[]): string[] {
  return headings.filter(({ level }) => level === headings[0]?.level).map(({ text }) => text);
}

/**
 * Collects what a page says about its job. Nothing is guessed, and nothing here picks a title.
 * `pageUrl` is where the page was found, to complete its relative links.
 */
export function extractFromHtml(html: string, pageUrl?: string): PageExtraction {
  const $ = cheerio.load(html.slice(0, MAX_HTML_CHARS));
  const { text, headings, links } = readVisiblePage($);
  const visibleText = text.slice(0, MAX_PAGE_TEXT_CHARS).trim();
  const titles = pageTitles($);
  const site = metaContent($, 'og:site_name');
  const jobData = findSiteJobData($, [...titles, ...mainHeadings(headings)]);

  const headingTexts = [...new Set(headings.map((heading) => heading.text))].slice(0, MAX_HEADINGS);
  const facts = [
    ...titles.map((title) => `Page title: ${title}`),
    ...(site === null ? [] : [`Site: ${site}`]),
    ...headingTexts.map((heading) => `Heading: ${heading}`),
    ...applyLinkLines($, links, visibleText, pageUrl),
    ...contactLinkLines($, links, visibleText),
  ];
  return { jobData, ...buildPageContent(facts, jobData, visibleText), visibleText };
}

// --- access barriers -----------------------------------------------------------------------

const CAPTCHA_MARKERS = /g-recaptcha|h-captcha|hcaptcha\.com|cf-challenge|challenge-platform|captcha-delivery|px-captcha/i;
const CHALLENGE_TITLES = /^\s*(just a moment|attention required|access denied|verify you are human|are you a robot)/i;
/** A page with more text than this was opened, whatever scripts or sign-in fields it also carries. */
const MIN_READABLE_CHARS = 1500;

/**
 * Detects a CAPTCHA, bot challenge or login wall. The task then fails with ACCESS_RESTRICTED:
 * JobVault never tries to get past these. Many readable job pages load a CAPTCHA script for their
 * apply form, so that alone means nothing. A page with job data is never a barrier.
 */
export function looksLikeAccessBarrier(html: string, page: PageExtraction): boolean {
  if (page.jobData !== null) {
    return false;
  }
  const $ = cheerio.load(html.slice(0, MAX_HTML_CHARS));
  if (CHALLENGE_TITLES.test($('title').first().text())) {
    return true;
  }
  const asksForProof = CAPTCHA_MARKERS.test(html) || $('input[type="password"]').length > 0;
  return asksForProof && page.visibleText.length < MIN_READABLE_CHARS;
}
