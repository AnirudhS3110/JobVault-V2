import type { ResumeErrorCode } from './resume.model.js';

/**
 * The only text a user ever sees for a failed resume read. Fixed sentences: raw errors, model
 * answers and file content never reach the resume document or the API response.
 */
export const RESUME_ERROR_MESSAGES: Record<ResumeErrorCode, string> = {
  AI_KEY_MISSING: 'Your Gemini API key was removed before the resume could be read, so save a key and try again.',
  AI_KEY_REJECTED: 'Google refused your Gemini API key, so save a new key and read the resume again.',
  RATE_LIMITED: 'Your Gemini API key has reached its limit, so try reading the resume again later.',
  NOTHING_FOUND: 'No roles or skills were found in this file, so check that it is a resume that lists them.',
  TIMEOUT: 'Reading the resume did not finish in time, so try reading it again.',
  READ_FAILED: 'The resume could not be read, so try reading it again.',
  QUEUE_UNAVAILABLE: 'Reading a resume is temporarily unavailable, so try again later.',
};

/** Fixed, user-safe sentences for the resume endpoints' own errors. */
export const RESUME_REQUEST_MESSAGES = {
  UNAUTHORIZED: 'Authentication required',
  NOT_FOUND: 'Resume not found',
  RESUME_UNAVAILABLE: 'Resume reading is not available on this server right now.',
  RESUME_TYPE_NOT_SUPPORTED: 'Upload the resume as a PDF file.',
  RESUME_TOO_LARGE: 'The resume must be 5 MB or smaller.',
  RESUME_INVALID: 'The file is empty or is not a valid PDF resume.',
  AI_KEY_REQUIRED: 'Save a working Gemini API key before uploading or reading a resume.',
  RESUME_LIMIT_REACHED: 'You have started 10 resume reads in the last 24 hours, so try again later.',
  RESUME_BUSY: 'The resume is already being read, so wait for it to finish before trying again.',
} as const;
