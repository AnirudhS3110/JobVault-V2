import type { JobRequirement } from './job-match.model.js';

/** Fewer requirements than this cannot give a percentage. */
export const MIN_REQUIREMENTS_FOR_SCORE = 3;

/**
 * The documented score formula: MUST weighs 2, NICE 1; met = 1, partly = 0.5, missing = 0;
 * round(100 * earned / possible). Fewer than 3 requirements gives null.
 */
export function scoreRequirements(requirements: readonly JobRequirement[]): number | null {
  if (requirements.length < MIN_REQUIREMENTS_FOR_SCORE) {
    return null;
  }

  let possible = 0;
  let earned = 0;
  for (const requirement of requirements) {
    const weight = requirement.importance === 'MUST' ? 2 : 1;
    const value =
      requirement.result === 'MET' ? 1 : requirement.result === 'PARTLY' ? 0.5 : 0;
    possible += weight;
    earned += weight * value;
  }

  return Math.round((100 * earned) / possible);
}
