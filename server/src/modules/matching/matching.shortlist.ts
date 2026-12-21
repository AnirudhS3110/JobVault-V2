import type { JobType } from '../job-preferences/job-preferences.model.js';
import type { PreferencesContent } from './matching.content.js';

export const MATCHING_SHORTLIST_SIZE = 20;

/** Words of a role that never earn role-word points on their own. */
export const IGNORED_ROLE_WORDS: ReadonlySet<string> = new Set([
  'senior',
  'junior',
  'and',
  'of',
  'the',
  'a',
  'an',
  'for',
  'in',
  'on',
  'at',
  'to',
  'with',
  'or',
]);

const JOB_TYPE_PATTERNS: Record<JobType, RegExp> = {
  FULL_TIME: /(?<![A-Za-z0-9])full[\s-]*time(?![A-Za-z0-9])/i,
  PART_TIME: /(?<![A-Za-z0-9])part[\s-]*time(?![A-Za-z0-9])/i,
  INTERNSHIP: /(?<![A-Za-z0-9])intern(?:ship)?s?(?![A-Za-z0-9])/i,
  CONTRACT: /(?<![A-Za-z0-9])contract(?:or)?(?![A-Za-z0-9])/i,
};

/** Escapes every regex metacharacter so user text is always matched literally. */
export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function termWords(term: string): string[] {
  return term
    .trim()
    .split(/\s+/)
    .filter((word) => word.length > 0);
}

/**
 * Builds the whole-word, case-insensitive matcher for one term.
 *
 * - Letters and digits around the term are rejected, so "Java" does not match "JavaScript" and
 *   "Go" does not match "Google".
 * - A trailing `+` or `#` is also rejected for a term that does not end in them, so "C" does not
 *   match "C++" or "C#", while "C++" and "C#" match themselves.
 * - The term is regex-escaped first, so ".NET", "Node.js", "C++" and "C#" are literal.
 * - Multi-word terms allow any whitespace run between their words.
 *
 * The pattern has only fixed literal pieces and whitespace runs, so it stays linear on long text.
 */
export function buildTermRegExp(term: string): RegExp {
  const words = termWords(term);
  const escaped = words.map(escapeRegExp).join('\\s+');
  const endsWithAlphanumeric = /[A-Za-z0-9]$/.test(term.trim());
  const rightBoundary = endsWithAlphanumeric
    ? '(?![A-Za-z0-9+#])'
    : '(?![A-Za-z0-9])';
  return new RegExp(`(?<![A-Za-z0-9])${escaped}${rightBoundary}`, 'i');
}

/** True when the term appears in the text as a whole word, in any letter case. */
export function containsTerm(text: string | null | undefined, term: string): boolean {
  const normalizedTerm = term.trim();
  if (!text || normalizedTerm.length === 0) {
    return false;
  }
  return buildTermRegExp(normalizedTerm).test(text);
}

function roleWords(role: string): string[] {
  return role
    .toLowerCase()
    .split(/[\s/,;:()[\]{}]+/)
    .filter(
      (word) => word.length > 0 && !IGNORED_ROLE_WORDS.has(word),
    );
}

export interface RelevanceJob {
  title: string;
  description: string | null;
  skills: readonly string[];
  location: string | null;
  employmentType: string | null;
}

export interface RelevanceBreakdown {
  role: number;
  skill: number;
  location: number;
  jobType: number;
  total: number;
}

interface CompiledRole {
  whole: RegExp;
  words: RegExp[];
}

interface CompiledDescriptionSkill {
  index: number;
  regex: RegExp;
}

/**
 * Compiles every wanted term once for a run. Scoring thousands of jobs then only tests the
 * already-built patterns, and all wanted skills are looked up in a description in one pass.
 */
export function createRelevanceScorer(
  preferences: PreferencesContent,
): (job: RelevanceJob) => RelevanceBreakdown | null {
  const roles: CompiledRole[] = preferences.roles
    .map((rawRole) => rawRole.trim())
    .filter((role) => role.length > 0)
    .map((role) => {
      const seen = new Set<string>();
      const words: RegExp[] = [];
      for (const word of roleWords(role)) {
        if (seen.has(word)) {
          continue;
        }
        seen.add(word);
        words.push(buildTermRegExp(word));
      }
      return { whole: buildTermRegExp(role), words };
    });

  const skillTerms = preferences.skills
    .map((rawSkill) => rawSkill.trim())
    .filter((skill) => skill.length > 0);
  const skillPatterns = skillTerms.map((skill) => buildTermRegExp(skill));

  // Longer terms first, so "Machine Learning" is preferred over a shorter overlapping term.
  const descriptionSkills: CompiledDescriptionSkill[] = skillPatterns
    .map((regex, index) => ({ index, regex }))
    .sort((a, b) => b.regex.source.length - a.regex.source.length);
  const descriptionRegex =
    descriptionSkills.length > 0
      ? new RegExp(descriptionSkills.map((entry) => `(${entry.regex.source})`).join('|'), 'gi')
      : null;

  const locationPatterns = preferences.locations
    .map((rawLocation) => rawLocation.trim())
    .filter((location) => location.length > 0)
    .map((location) => buildTermRegExp(location));

  const typePatterns = preferences.jobTypes
    .map((wanted) => JOB_TYPE_PATTERNS[wanted])
    .filter((pattern): pattern is RegExp => pattern !== undefined);

  return (job: RelevanceJob): RelevanceBreakdown | null => {
    let role = 0;
    for (const wantedRole of roles) {
      if (wantedRole.whole.test(job.title)) {
        role += 6;
        continue;
      }
      for (const word of wantedRole.words) {
        if (word.test(job.title)) {
          role += 2;
        }
      }
    }

    const descriptionSkillsWanted = new Set<number>();
    let skill = 0;
    for (let index = 0; index < skillPatterns.length; index += 1) {
      const pattern = skillPatterns[index];
      if (!pattern) {
        continue;
      }
      if (job.skills.some((jobSkill) => pattern.test(jobSkill))) {
        skill += 3;
      } else if (pattern.test(job.title)) {
        skill += 3;
      } else {
        descriptionSkillsWanted.add(index);
      }
    }

    if (
      descriptionRegex &&
      descriptionSkillsWanted.size > 0 &&
      job.description !== null &&
      job.description.length > 0
    ) {
      const found = new Set<number>();
      descriptionRegex.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = descriptionRegex.exec(job.description)) !== null) {
        for (let group = 0; group < descriptionSkills.length; group += 1) {
          if (match[group + 1] !== undefined) {
            const skillIndex = descriptionSkills[group]?.index;
            if (skillIndex !== undefined && descriptionSkillsWanted.has(skillIndex)) {
              found.add(skillIndex);
            }
            break;
          }
        }
        if (found.size === descriptionSkillsWanted.size) {
          break;
        }
      }
      descriptionRegex.lastIndex = 0;
      skill += found.size;
    }

    const location =
      job.location !== null &&
      locationPatterns.some((pattern) => pattern.test(job.location ?? ''))
        ? 2
        : 0;

    const jobType =
      job.employmentType !== null &&
      typePatterns.some((pattern) => pattern.test(job.employmentType ?? ''))
        ? 2
        : 0;

    if (role === 0 && skill === 0) {
      return null;
    }
    return { role, skill, location, jobType, total: role + skill + location + jobType };
  };
}

/**
 * The documented relevance points for one job:
 * - a whole role in the title 6; otherwise each role word in the title 2;
 * - each skill among the job's skills 3, else in the title 3, else in the description 1;
 * - a wanted location in the job's location 2;
 * - a wanted job type matching the job's employment type 2 / 2.
 * Returns null when the job earns neither a role nor a skill point.
 */
export function relevanceBreakdown(
  preferences: PreferencesContent,
  job: RelevanceJob,
): RelevanceBreakdown | null {
  return createRelevanceScorer(preferences)(job);
}

/** The relevance score of one job, or null when the job is left out. */
export function relevanceScore(preferences: PreferencesContent, job: RelevanceJob): number | null {
  return relevanceBreakdown(preferences, job)?.total ?? null;
}
