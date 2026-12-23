import { buildPageContent, type PageExtraction } from './extractors.js';
import type { ICapturedPost } from './extraction.model.js';
import type { SiteJobData } from './job-data.js';

/** Turns what the browser extension sent into the same page shape the worker reads. */
export function toCapturedPage(captured: ICapturedPost): PageExtraction {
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
    captured.kind === 'POST' && captured.author !== null ? [`Page title: LinkedIn post by ${captured.author}`] : [];
  return {
    jobData,
    ...buildPageContent(facts, jobData, captured.text),
    visibleText: captured.text,
  };
}
