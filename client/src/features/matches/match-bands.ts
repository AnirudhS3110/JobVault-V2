import type { Match } from '@/features/matches/matches-api'

/** Starting thresholds (docs/DECISIONS.md AC2): 80 and over is strong, 60 to 79 is good. */
export const STRONG_MATCH_MIN = 80
export const GOOD_MATCH_MIN = 60

export type MatchBand = 'strong' | 'good' | 'weaker' | 'unscored'

export const MATCH_BAND_ORDER = ['strong', 'good', 'weaker', 'unscored'] as const

export interface MatchGroups {
  strong: Match[]
  good: Match[]
  weaker: Match[]
  unscored: Match[]
}

export function bandForScore(score: number | null): MatchBand {
  if (score === null) return 'unscored'
  if (score >= STRONG_MATCH_MIN) return 'strong'
  if (score >= GOOD_MATCH_MIN) return 'good'
  return 'weaker'
}

/**
 * Splits the server's list into the page's bands without sorting: the server already ranks the list and each group
 * keeps that order. An unscored match (fewer than 3 requirements) has no percentage.
 */
export function groupMatches(matches: readonly Match[]): MatchGroups {
  const groups: MatchGroups = { strong: [], good: [], weaker: [], unscored: [] }
  for (const match of matches) {
    groups[bandForScore(match.score)].push(match)
  }
  return groups
}
