import {
  ERROR_FALLBACK_BODIES,
  INCOMPLETE_TITLE,
  RUN_ERROR_TITLES,
  START_ERROR_TITLES,
} from '@/features/matches/matches-copy'
import type { MatchError } from '@/features/matches/matches-api'
import { describeError } from '@/lib/describe-error'
import { isApiError } from '@/services/api-error'

export type MatchAction = 'ai-help' | 'preferences'

export interface MatchFailure {
  title: string
  /** The server's own sentence when it sent one; our wording only if it sent none. */
  body: string
  actions: readonly MatchAction[]
}

function sentenceOf(error: MatchError | null | undefined, fallback: string): string {
  const sentence = error?.message.trim()
  return sentence ? sentence : fallback
}

function actionsFor(code: string | null): readonly MatchAction[] {
  if (code === 'AI_KEY_MISSING' || code === 'AI_KEY_REJECTED') return ['ai-help']
  if (code === 'CANCELLED' || code === 'PREFERENCES_REQUIRED') return ['preferences']
  return []
}

/** What a failed or incomplete run's `error` means for the page. Branches on the code, never on the message. */
export function describeRunFailure(error: MatchError | null | undefined, incomplete = false): MatchFailure {
  const code = error?.code ?? null
  const title = incomplete
    ? INCOMPLETE_TITLE
    : (code ? RUN_ERROR_TITLES[code] : undefined) ?? (RUN_ERROR_TITLES.RUN_FAILED ?? 'Finding matches failed')
  const fallback = (code ? ERROR_FALLBACK_BODIES[code] : undefined) ?? (ERROR_FALLBACK_BODIES.UNKNOWN ?? '')
  return {
    title,
    body: sentenceOf(error, fallback),
    actions: actionsFor(code),
  }
}

/** What a failed `POST /api/matches/runs` means for the page. */
export function describeStartFailure(error: unknown): MatchFailure {
  if (isApiError(error)) {
    const title =
      START_ERROR_TITLES[error.code] ??
      (START_ERROR_TITLES.START_FAILED ?? "Couldn't find matches")
    const fallback = ERROR_FALLBACK_BODIES[error.code] ?? (ERROR_FALLBACK_BODIES.START_FAILED ?? '')
    const sentence = error.message.trim()
    return {
      title,
      body: sentence ? sentence : fallback,
      actions: actionsFor(error.code) ?? [],
    }
  }
  return {
    title: START_ERROR_TITLES.START_FAILED ?? "Couldn't find matches",
    body: describeError(error),
    actions: [],
  }
}
