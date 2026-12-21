import { describe, expect, it } from 'vitest';
import { AI_KEY_REQUIRED_MESSAGE, EXTRACTION_ERROR_MESSAGES } from './extraction.messages.js';

describe('extraction messages', () => {
  it('pins every sentence to the plan table, so the server and the client cannot drift apart', () => {
    const cannotBeRead = "This website can't be read. Enter the job details yourself and post it.";
    const needsKey = 'Reading links needs a working Gemini key. Add one, or enter the details yourself.';
    const didNotFinish = 'Reading the link did not finish. Try again, or enter the details yourself.';

    expect(EXTRACTION_ERROR_MESSAGES).toEqual({
      SITE_RESTRICTED: cannotBeRead,
      ACCESS_RESTRICTED: cannotBeRead,
      URL_BLOCKED: cannotBeRead,
      PAGE_TIMEOUT: cannotBeRead,
      NAVIGATION_FAILED: cannotBeRead,
      UNSUPPORTED_CONTENT: cannotBeRead,
      JOB_LIST: 'This page lists several jobs. Open the one you want and paste its link, or enter the details yourself.',
      NOTHING_EXTRACTED:
        'No job was found on this page. It may have closed. Enter the details yourself if you still want to add it.',
      AI_KEY_MISSING: needsKey,
      AI_KEY_REJECTED: needsKey,
      RATE_LIMITED: 'Your Gemini key has reached its limit. Try later, or enter the details yourself.',
      AI_UNAVAILABLE: 'The AI could not read this page just now. Try again, or enter the details yourself.',
      TASK_TIMEOUT: didNotFinish,
      WORKER_ERROR: didNotFinish,
      QUEUE_UNAVAILABLE: 'Reading links is not available right now. Try again later, or enter the details yourself.',
    });
    expect(AI_KEY_REQUIRED_MESSAGE).toBe(needsKey);
  });
});
