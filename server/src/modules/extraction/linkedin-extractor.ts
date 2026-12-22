import * as cheerio from 'cheerio';
import { buildPageContent, MAX_HTML_CHARS, MAX_PAGE_TEXT_CHARS, type PageExtraction } from './extractors.js';
import type { SiteJobData } from './job-data.js';
import { applyLinkLines, contactLinkLines } from './page-links.js';
import { clean, htmlToText } from './page-text.js';

/**
 * Reads a public LinkedIn job or post page (docs/DECISIONS.md Y4). The general extractor does not
 * fit: these pages carry no JobPosting data, and always embed a sign-in form and other people's
 * comments around the content. Only the job or the post itself is read.
 */

const JOB_TITLE = '.topcard__title';
const JOB_COMPANY = '.topcard__org-name-link';
const JOB_LOCATION = 'span.topcard__flavor--bullet';
const JOB_DESCRIPTION = '.show-more-less-html__markup';
const JOB_CRITERION = '.description__job-criteria-item';
const POST_TEXT = '[data-test-id="main-feed-activity-card__commentary"]';

/** Returns null when the page shows neither a job nor a post, which means LinkedIn withheld it. */
export function extractFromLinkedIn(html: string): PageExtraction | null {
  const $ = cheerio.load(html.slice(0, MAX_HTML_CHARS));
  const text = (selector: string, maxLength: number): string | null => clean($(selector).first().text(), maxLength);
  const block = (selector: string): string | null =>
    htmlToText($(selector).first().html() ?? '').slice(0, MAX_PAGE_TEXT_CHARS) || null;

  const linksIn = (selector: string, shown: string): string[] => {
    const links = $(selector).first().find('a[href]').toArray();
    return [...applyLinkLines($, links, shown), ...contactLinkLines($, links, shown)];
  };

  const title = text(JOB_TITLE, 200);
  if (title) {
    const description = block(JOB_DESCRIPTION);
    const employment = $(JOB_CRITERION)
      .filter((_index, item) => /^employment type$/i.test($(item).find('h3').text().trim()))
      .first()
      .find('span');
    const jobData: SiteJobData = {
      title,
      company: text(JOB_COMPANY, 200),
      location: text(JOB_LOCATION, 200),
      employmentType: clean(employment.text(), 100),
      description,
      experience: null,
      salary: null,
      internshipDuration: null,
      skills: [],
      closingDate: null,
    };
    const visibleText = description ?? '';
    return { jobData, ...buildPageContent(linksIn(JOB_DESCRIPTION, visibleText), jobData, visibleText), visibleText };
  }

  // A post has no title or company of its own: its author is often a person, not the employer.
  const post = block(POST_TEXT);
  return post ? { jobData: null, ...buildPageContent(linksIn(POST_TEXT, post), null, post), visibleText: post } : null;
}
