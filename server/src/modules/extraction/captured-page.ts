import { buildPageContent, type PageExtraction } from './extractors.js';
import type { ICapturedPost } from './extraction.model.js';
import type { SiteJobData } from './job-data.js';
import { isLinkedInHost } from './url-guard.js';

function authorLine(author: string, sourceUrl: string | null): string {
  if (sourceUrl === null || sourceUrl.trim() === '') {
    return `LinkedIn post by ${author}`;
  }
  try {
    return isLinkedInHost(new URL(sourceUrl).hostname) ? `LinkedIn post by ${author}` : `Post by ${author}`;
  } catch {
    return `Post by ${author}`;
  }
}

/** Turns what the browser extension sent into the same page shape the worker reads. */
export function toCapturedPage(captured: ICapturedPost, sourceUrl: string | null = null): PageExtraction {
  const jobData: SiteJobData | null =
    captured.kind === 'JOB' && captured.title !== null
      ? {
          title: captured.title,
          company: captured.company,
          location: captured.location,
          description: null,
          employmentType: null,
          experience: null,
          salary: null,
          internshipDuration: null,
          skills: [],
          closingDate: null,
        }
      : null;
  const facts =
    captured.kind === 'POST' && captured.author !== null
      ? [`Page title: ${authorLine(captured.author, sourceUrl)}`]
      : [];
  return {
    jobData,
    ...buildPageContent(facts, jobData, captured.text),
    visibleText: captured.text,
  };
}
