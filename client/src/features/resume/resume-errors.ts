import type { ResumeError } from '@/features/resume/resume-api'
import {
  AI_KEY_FAILED_FALLBACK,
  AI_KEY_FAILED_TITLE,
  INVALID_RESUME_FALLBACK,
  INVALID_RESUME_TITLE,
  KEY_REQUIRED_FALLBACK,
  KEY_NEEDED_TITLE,
  LIMIT_REACHED_FALLBACK,
  LIMIT_REACHED_TITLE,
  NOTHING_FOUND_FALLBACK,
  NOTHING_FOUND_TITLE,
  READ_BUSY_FALLBACK,
  READ_BUSY_TITLE,
  READ_ERROR_TITLE,
  READ_FAILED_FALLBACK,
  READ_FAILED_TITLE,
  READ_NOT_FOUND_FALLBACK,
  READ_NOT_FOUND_TITLE,
  TOO_LARGE_FALLBACK,
  TOO_LARGE_TITLE,
  TYPE_NOT_SUPPORTED_FALLBACK,
  TYPE_NOT_SUPPORTED_TITLE,
  UNAVAILABLE_FALLBACK,
  UNAVAILABLE_TITLE,
  UPLOAD_ERROR_TITLE,
} from '@/features/resume/resume-copy'
import { describeError } from '@/lib/describe-error'
import { isApiError } from '@/services/api-error'

export type ResumeAction = 'read-again' | 'choose-file' | 'ai-help'

export interface ResumeFailure {
  title: string
  /** The server's own sentence when it sent one; our wording only if it sent none. */
  body: string
  actions: readonly ResumeAction[]
}

interface FailureRule {
  title: string
  fallbackBody: string
  actions: readonly ResumeAction[]
}

const READ_FAILURE_RULES: Record<string, FailureRule> = {
  AI_KEY_MISSING: {
    title: AI_KEY_FAILED_TITLE,
    fallbackBody: AI_KEY_FAILED_FALLBACK,
    actions: ['ai-help'],
  },
  AI_KEY_REJECTED: {
    title: AI_KEY_FAILED_TITLE,
    fallbackBody: AI_KEY_FAILED_FALLBACK,
    actions: ['ai-help'],
  },
  RATE_LIMITED: {
    title: READ_FAILED_TITLE,
    fallbackBody: READ_FAILED_FALLBACK,
    actions: ['read-again'],
  },
  TIMEOUT: {
    title: READ_FAILED_TITLE,
    fallbackBody: READ_FAILED_FALLBACK,
    actions: ['read-again'],
  },
  READ_FAILED: {
    title: READ_FAILED_TITLE,
    fallbackBody: READ_FAILED_FALLBACK,
    // Another file too: one with a password, for example, fails every time.
    actions: ['read-again', 'choose-file'],
  },
  QUEUE_UNAVAILABLE: {
    title: READ_FAILED_TITLE,
    fallbackBody: READ_FAILED_FALLBACK,
    actions: ['read-again'],
  },
  NOTHING_FOUND: {
    title: NOTHING_FOUND_TITLE,
    fallbackBody: NOTHING_FOUND_FALLBACK,
    actions: ['choose-file'],
  },
}

const UNKNOWN_READ_FAILURE: FailureRule = {
  title: READ_FAILED_TITLE,
  fallbackBody: READ_FAILED_FALLBACK,
  actions: ['read-again'],
}

/** Branches on a failed read's error code, never on its message (docs/API.md section 1). */
export function describeReadFailure(error: ResumeError | null | undefined): ResumeFailure {
  const rule = (error && READ_FAILURE_RULES[error.code]) || UNKNOWN_READ_FAILURE
  const sentence = error?.message.trim()
  return { title: rule.title, body: sentence ? sentence : rule.fallbackBody, actions: rule.actions }
}

function messageFor(error: unknown, fallback: string): string {
  if (!isApiError(error)) return describeError(error)
  const sentence = error.message.trim()
  return sentence ? sentence : fallback
}

interface StartRule {
  title: string
  fallbackBody: string
  actions: readonly ResumeAction[]
}

const UPLOAD_RULES: Record<string, StartRule> = {
  RESUME_INVALID: { title: INVALID_RESUME_TITLE, fallbackBody: INVALID_RESUME_FALLBACK, actions: ['choose-file'] },
  AI_KEY_REQUIRED: { title: KEY_NEEDED_TITLE, fallbackBody: KEY_REQUIRED_FALLBACK, actions: ['ai-help'] },
  RESUME_TOO_LARGE: { title: TOO_LARGE_TITLE, fallbackBody: TOO_LARGE_FALLBACK, actions: ['choose-file'] },
  RESUME_TYPE_NOT_SUPPORTED: {
    title: TYPE_NOT_SUPPORTED_TITLE,
    fallbackBody: TYPE_NOT_SUPPORTED_FALLBACK,
    actions: ['choose-file'],
  },
  RESUME_LIMIT_REACHED: { title: LIMIT_REACHED_TITLE, fallbackBody: LIMIT_REACHED_FALLBACK, actions: [] },
  RESUME_UNAVAILABLE: { title: UNAVAILABLE_TITLE, fallbackBody: UNAVAILABLE_FALLBACK, actions: [] },
}

const READ_START_RULES: Record<string, StartRule> = {
  ...UPLOAD_RULES,
  NOT_FOUND: { title: READ_NOT_FOUND_TITLE, fallbackBody: READ_NOT_FOUND_FALLBACK, actions: ['choose-file'] },
  RESUME_BUSY: { title: READ_BUSY_TITLE, fallbackBody: READ_BUSY_FALLBACK, actions: [] },
}

/** What a failed `POST /api/resume` or `POST /api/resume/read` means for the panel. */
export function describeStartError(error: unknown, kind: 'upload' | 'read'): ResumeFailure {
  const code = isApiError(error) ? error.code : null
  const rule = (code && (kind === 'upload' ? UPLOAD_RULES : READ_START_RULES)[code]) || null
  if (rule) {
    return { title: rule.title, body: messageFor(error, rule.fallbackBody), actions: rule.actions }
  }
  return {
    title: kind === 'upload' ? UPLOAD_ERROR_TITLE : READ_ERROR_TITLE,
    body: describeError(error),
    actions: kind === 'upload' ? ['choose-file'] : [],
  }
}
