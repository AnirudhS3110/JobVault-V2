import type { ExtractionErrorCode } from './extraction.model.js';

const CANNOT_BE_READ = "This website can't be read. Enter the job details yourself and post it.";
const NOT_FINISHED = 'Reading the link did not finish. Try again, or enter the details yourself.';

/** Shown when a link is submitted without a working key, and when a task finds that it is gone. */
export const AI_KEY_REQUIRED_MESSAGE = 'Reading links needs a working Gemini key. Add one, or enter the details yourself.';

/** Shown when the daily extraction limit is reached, for pasted links and for a batch. */
export const EXTRACTION_LIMIT_REACHED_MESSAGE =
  'You have reached the extraction limit. Wait for current extractions to finish, or enter the job manually.';

/** A browser-extension refusal for a post or page link that cannot be read. */
export const LINK_NOT_ALLOWED_MESSAGE =
  "This link can't be read. Use a public http or https link to the job page or post.";

/** A LinkedIn job sent without text while LinkedIn pages cannot be opened. */
export const DESCRIPTION_NEEDED_MESSAGE = 'Open this job on LinkedIn once, so that its description can be read.';

/** A post only a limited LinkedIn audience can see. */
export const POST_NOT_PUBLIC_MESSAGE = 'This post is not public on LinkedIn, so it can only be saved as private.';

/** Only a failed extension post can be read again. */
export const EXTRACTION_NOT_RETRYABLE_MESSAGE = 'Only a failed post can be tried again.';

/**
 * The only text a user ever sees for a failed extraction. Fixed sentences: raw errors, URLs and
 * stack traces never reach the task document or the API response.
 */
export const EXTRACTION_ERROR_MESSAGES: Record<ExtractionErrorCode, string> = {
  SITE_RESTRICTED: CANNOT_BE_READ,
  ACCESS_RESTRICTED: CANNOT_BE_READ,
  URL_BLOCKED: CANNOT_BE_READ,
  PAGE_TIMEOUT: CANNOT_BE_READ,
  NAVIGATION_FAILED: CANNOT_BE_READ,
  UNSUPPORTED_CONTENT: CANNOT_BE_READ,
  JOB_LIST: 'This page lists several jobs. Open the one you want and paste its link, or enter the details yourself.',
  NOTHING_EXTRACTED:
    'No job was found on this page. It may have closed. Enter the details yourself if you still want to add it.',
  AI_KEY_MISSING: AI_KEY_REQUIRED_MESSAGE,
  AI_KEY_REJECTED: AI_KEY_REQUIRED_MESSAGE,
  RATE_LIMITED: 'Your Gemini key has reached its limit. Try later, or enter the details yourself.',
  AI_UNAVAILABLE: 'The AI could not read this page just now. Try again, or enter the details yourself.',
  TASK_TIMEOUT: NOT_FINISHED,
  WORKER_ERROR: NOT_FINISHED,
  QUEUE_UNAVAILABLE: 'Reading links is not available right now. Try again later, or enter the details yourself.',
};
