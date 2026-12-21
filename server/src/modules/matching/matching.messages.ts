import type { MatchErrorCode } from './match-run.model.js';

/**
 * The only text a user ever sees for a failed or incomplete match run. Fixed sentences: raw
 * errors, job text, preferences, keys and model answers never reach the run or the API response.
 */
export const MATCH_ERROR_MESSAGES: Record<MatchErrorCode, string> = {
  AI_KEY_MISSING: 'Your Gemini API key was removed before the jobs could be scored, so save a key and try again.',
  AI_KEY_REJECTED: 'Google refused your Gemini API key, so save a new key and try again.',
  RATE_LIMITED: 'Your Gemini API key has reached its limit, so try again later.',
  CANCELLED: 'Your job preferences were deleted, so this match run was cancelled.',
  TIMEOUT: 'Matching did not finish in time, so try again.',
  SCORING_FAILED: 'Not every job could be scored, so try again.',
  QUEUE_UNAVAILABLE: 'Matching is temporarily unavailable, so try again later.',
};

/** Fixed, user-safe sentences for the matches endpoints' own errors. */
export const MATCH_REQUEST_MESSAGES = {
  UNAUTHORIZED: 'Authentication required',
  MATCHING_UNAVAILABLE: 'Matching is not available on this server right now.',
  PREFERENCES_REQUIRED: 'Save your job preferences before finding matches.',
  AI_KEY_REQUIRED: 'Save a working Gemini API key before finding matches.',
  MATCH_LIMIT_REACHED: 'You have started 5 match runs in the last 24 hours, so try again later.',
} as const;
