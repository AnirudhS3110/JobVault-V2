import { LIMIT_BODY, LIMIT_TITLE, START_ERROR_TITLE, URL_NOT_ALLOWED_MESSAGE } from '@/features/extraction/extraction-copy'
import { URL_INVALID } from '@/features/jobs/job-form-copy'
import { describeError } from '@/lib/describe-error'
import { isApiError } from '@/services/api-error'

/** Whether "Try again" is offered: always, never, or once a working Gemini key is saved. */
export type RetryRule = 'yes' | 'no' | 'with-key'

export interface FailureInfo {
  /** The server's own sentence (fixed and user-safe), shown as plain text; our wording only if it sent none. */
  message: string
  retry: RetryRule
}

// Our copy of the server's sentences. Shown only when the server sent none (docs/API.md "Extraction").
const CANT_READ = "This website can't be read. Enter the job details yourself and post it."
const NEEDS_KEY = 'Reading links needs a working Gemini key. Add one, or enter the details yourself.'
const NOT_FINISHED = 'Reading the link did not finish. Try again, or enter the details yourself.'
const NOT_AVAILABLE = 'Reading links is not available right now. Try again later, or enter the details yourself.'
const UNKNOWN = 'Something went wrong while reading the page. Try again, or enter the details yourself.'

const RULES: Record<string, FailureInfo> = {
  SITE_RESTRICTED: { message: CANT_READ, retry: 'no' },
  ACCESS_RESTRICTED: { message: CANT_READ, retry: 'no' },
  URL_BLOCKED: { message: CANT_READ, retry: 'no' },
  UNSUPPORTED_CONTENT: { message: CANT_READ, retry: 'no' },
  PAGE_TIMEOUT: { message: CANT_READ, retry: 'yes' },
  NAVIGATION_FAILED: { message: CANT_READ, retry: 'yes' },
  JOB_LIST: { message: 'This page lists several jobs. Open the one you want and paste its link, or enter the details yourself.', retry: 'no' },
  NOTHING_EXTRACTED: { message: 'No job was found on this page. It may have closed. Enter the details yourself if you still want to add it.', retry: 'no' },
  AI_KEY_REQUIRED: { message: NEEDS_KEY, retry: 'with-key' },
  AI_KEY_MISSING: { message: NEEDS_KEY, retry: 'with-key' },
  AI_KEY_REJECTED: { message: NEEDS_KEY, retry: 'with-key' },
  RATE_LIMITED: { message: 'Your Gemini key has reached its limit. Try later, or enter the details yourself.', retry: 'yes' },
  AI_UNAVAILABLE: { message: 'The AI could not read this page just now. Try again, or enter the details yourself.', retry: 'yes' },
  TASK_TIMEOUT: { message: NOT_FINISHED, retry: 'yes' },
  WORKER_ERROR: { message: NOT_FINISHED, retry: 'yes' },
  QUEUE_UNAVAILABLE: { message: NOT_AVAILABLE, retry: 'yes' },
}

const UNKNOWN_RULE: FailureInfo = { message: UNKNOWN, retry: 'yes' }

/** Branches on the task's error code, never on its message (docs/API.md section 1). */
export function describeTaskFailure(error: { code: string; message: string } | null | undefined): FailureInfo {
  const rule = (error && RULES[error.code]) || UNKNOWN_RULE
  const sentence = error?.message.trim()
  return { message: sentence ? sentence : rule.message, retry: rule.retry }
}

/** What a failed `POST /api/extractions` means for the page. */
export type StartFailure =
  | { kind: 'field'; message: string }
  | { kind: 'restricted'; message: string }
  /** 409: no working Gemini key. Not an error: the page shows the card to add one. */
  | { kind: 'key-required' }
  | { kind: 'limit'; title: string; body: string }
  | { kind: 'unavailable'; message: string }
  | { kind: 'other'; title: string; body: string }

/** The failures of starting that show as a notice. The others have a place of their own: the field, the manual form, the key card. */
export type Problem = Exclude<StartFailure, { kind: 'field' } | { kind: 'restricted' } | { kind: 'key-required' }>

/** The failure as a notice, or null when it shows somewhere else (or there is none). */
export function problemOf(failure: StartFailure | null): Problem | null {
  return failure && failure.kind !== 'field' && failure.kind !== 'restricted' && failure.kind !== 'key-required' ? failure : null
}

export function describeStartError(error: unknown): StartFailure {
  if (isApiError(error)) {
    switch (error.code) {
      case 'VALIDATION_ERROR':
        return { kind: 'field', message: URL_INVALID }
      case 'URL_NOT_ALLOWED':
        return { kind: 'field', message: URL_NOT_ALLOWED_MESSAGE }
      case 'SITE_RESTRICTED':
        return { kind: 'restricted', message: error.message }
      case 'AI_KEY_REQUIRED':
        return { kind: 'key-required' }
      case 'EXTRACTION_LIMIT_REACHED':
        return { kind: 'limit', title: LIMIT_TITLE, body: LIMIT_BODY }
      case 'EXTRACTION_UNAVAILABLE':
        return { kind: 'unavailable', message: error.message.trim() || NOT_AVAILABLE }
    }
  }
  return { kind: 'other', title: START_ERROR_TITLE, body: describeError(error) }
}
