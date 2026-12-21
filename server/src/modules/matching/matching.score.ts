import type { JobRequirement, RequirementResult } from './job-match.model.js';

/** Fewer requirements than this cannot give a percentage. */
export const MIN_REQUIREMENTS_FOR_SCORE = 3;

/** A stated minimum above this is treated as a wrong model answer and ignored. */
export const MAX_REASONABLE_MINIMUM_YEARS = 50;

/** Highest score allowed when a must-have is more than one year short. */
export const EXPERIENCE_SHORT_MORE_THAN_ONE_YEAR_CAP = 59;

/** Highest score allowed when a must-have is up to one year short. */
export const EXPERIENCE_SHORT_UP_TO_ONE_YEAR_CAP = 79;

export interface RequirementScoreInput extends JobRequirement {
  asksExperience?: boolean;
  minimumYears?: number;
}

export interface MatchScoreResult {
  score: number | null;
  limitedByExperience: boolean;
}

function minimumYearsOf(requirement: RequirementScoreInput): number | null {
  if (requirement.asksExperience === false) {
    return null;
  }
  const minimum = requirement.minimumYears;
  if (
    typeof minimum !== 'number' ||
    !Number.isFinite(minimum) ||
    minimum < 0 ||
    minimum > MAX_REASONABLE_MINIMUM_YEARS
  ) {
    return null;
  }
  return minimum;
}

const RESULT_VALUE: Record<RequirementResult, number> = {
  MET: 1,
  PARTLY: 0.5,
  MISSING: 0,
};

function rawScore(
  requirements: readonly RequirementScoreInput[],
  resolve: (requirement: RequirementScoreInput, index: number) => {
    result: RequirementResult;
  },
): number | null {
  if (requirements.length < MIN_REQUIREMENTS_FOR_SCORE) {
    return null;
  }
  let possible = 0;
  let earned = 0;
  requirements.forEach((requirement, index) => {
    const weight = requirement.importance === 'MUST' ? 2 : 1;
    const value = RESULT_VALUE[resolve(requirement, index).result];
    possible += weight;
    earned += weight * value;
  });
  return Math.round((100 * earned) / possible);
}

/**
 * The documented score formula with the experience rules of stage 4b:
 * MUST weighs 2, NICE 1; met = 1, partly = 0.5, missing = 0; round(100 * earned / possible).
 * Fewer than 3 requirements gives null.
 *
 * When a requirement states a minimum number of years and the person has fewer:
 * - up to one year short: the result is at most PARTLY;
 * - more than one year short: the result is MISSING;
 * - meeting the years leaves Gemini's reading unchanged.
 * A must-have that is short this way caps the score at 79 (up to one year short) or 59 (more).
 * `limitedByExperience` is true only when these rules actually lowered the final score.
 */
export function scoreMatchRequirements(
  requirements: readonly RequirementScoreInput[],
  experienceYears: number | null,
): MatchScoreResult {
  const withoutExperienceRules = rawScore(requirements, (requirement) => ({
    result: requirement.result,
  }));
  if (withoutExperienceRules === null) {
    return { score: null, limitedByExperience: false };
  }

  const effectiveResults = new Map<number, RequirementResult>();
  let mustShortfall = 0;

  requirements.forEach((requirement, index) => {
    let result = requirement.result;
    const minimum = minimumYearsOf(requirement);
    if (minimum !== null && experienceYears !== null) {
      const shortfall = minimum - experienceYears;
      if (shortfall > 0) {
        if (shortfall > 1) {
          result = 'MISSING';
        } else if (result === 'MET') {
          result = 'PARTLY';
        }
        if (requirement.importance === 'MUST' && shortfall > mustShortfall) {
          mustShortfall = shortfall;
        }
      }
    }
    effectiveResults.set(index, result);
  });

  const computed =
    rawScore(requirements, (_requirement, index) => ({
      result: effectiveResults.get(index) ?? 'MISSING',
    })) ?? 0;

  let score = computed;
  if (mustShortfall > 0) {
    const cap =
      mustShortfall > 1
        ? EXPERIENCE_SHORT_MORE_THAN_ONE_YEAR_CAP
        : EXPERIENCE_SHORT_UP_TO_ONE_YEAR_CAP;
    score = Math.min(score, cap);
  }

  return {
    score,
    limitedByExperience: score < withoutExperienceRules,
  };
}

/**
 * The score alone. Kept with the original signature; passing the person's years applies the
 * stage 4b experience rules.
 */
export function scoreRequirements(
  requirements: readonly RequirementScoreInput[],
  experienceYears: number | null = null,
): number | null {
  return scoreMatchRequirements(requirements, experienceYears).score;
}
