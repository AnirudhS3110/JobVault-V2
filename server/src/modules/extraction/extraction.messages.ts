import type { ExtractionErrorCode } from './extraction.model.js';

const CANNOT_BE_READ = "This website can't be read. Enter the job details yourself and post it.";
const NOT_FINISHED = 'Reading the link did not finish. Try again, or enter the details yourself.';

/** Shown when a link is submitted without a working key, and when a task finds that it is gone. */
export const AI_KEY_REQUIRED_MESSAGE = 'Reading links needs a working Gemini key. Add one, or enter the details yourself.';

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
