import type { JobType } from '../job-preferences/job-preferences.model.js';
import {
  jobContentHash,
  preferencesContentHash,
  type JobContent,
  type PreferencesContent,
} from './matching.content.js';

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

function matchesJobType(employmentType: string, wanted: JobType): boolean {
  return JOB_TYPE_PATTERNS[wanted].test(employmentType);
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
  let role = 0;
  for (const rawRole of preferences.roles) {
    const wantedRole = rawRole.trim();
    if (wantedRole.length === 0) {
      continue;
    }
    if (containsTerm(job.title, wantedRole)) {
      role += 6;
      continue;
    }
    const seen = new Set<string>();
    for (const word of roleWords(wantedRole)) {
      if (seen.has(word)) {
        continue;
      }
      seen.add(word);
      if (containsTerm(job.title, word)) {
        role += 2;
      }
    }
  }

  let skill = 0;
  for (const rawSkill of preferences.skills) {
    const wantedSkill = rawSkill.trim();
    if (wantedSkill.length === 0) {
      continue;
    }
    const inJobSkills = job.skills.some((jobSkill) => containsTerm(jobSkill, wantedSkill));
    if (inJobSkills) {
      skill += 3;
    } else if (containsTerm(job.title, wantedSkill)) {
      skill += 3;
    } else if (containsTerm(job.description, wantedSkill)) {
      skill += 1;
    }
  }

  const location =
    job.location !== null &&
    preferences.locations.some((wanted) => containsTerm(job.location, wanted))
      ? 2
      : 0;

  const jobType =
    job.employmentType !== null &&
    preferences.jobTypes.some((wanted) => matchesJobType(job.employmentType ?? '', wanted))
      ? 2
      : 0;

  if (role === 0 && skill === 0) {
    return null;
  }
  return { role, skill, location, jobType, total: role + skill + location + jobType };
}

/** The relevance score of one job, or null when the job is left out. */
export function relevanceScore(preferences: PreferencesContent, job: RelevanceJob): number | null {
  return relevanceBreakdown(preferences, job)?.total ?? null;
}

/** Terms from preferences that make a job a candidate: wanted skills and wanted role words. */
export function mentionTerms(preferences: PreferencesContent): string[] {
  const terms = new Map<string, string>();
  for (const rawSkill of preferences.skills) {
    const skill = rawSkill.trim();
    if (skill.length > 0 && !terms.has(skill.toLowerCase())) {
      terms.set(skill.toLowerCase(), skill);
    }
  }
  for (const role of preferences.roles) {
    for (const word of roleWords(role)) {
      if (!terms.has(word)) {
        terms.set(word, word);
      }
    }
  }
  return [...terms.values()];
}

export interface ShortlistCandidate {
  jobId: string;
  createdAt: Date;
  content: JobContent;
}

export interface CurrentMatchKey {
  jobId: string;
  preferencesHash: string;
  contentHash: string;
}

export interface ShortlistEntry {
  jobId: string;
  createdAt: Date;
  content: JobContent;
  contentHash: string;
  relevance: number;
}

/**
 * Pure shortlist: candidates with a role or skill point, not already matched under the same
 * preferences and job content, best relevance first and newest first on ties, at most `limit`.
 */
export function shortlistJobs(
  preferences: PreferencesContent,
  candidates: readonly ShortlistCandidate[],
  currentMatches: readonly CurrentMatchKey[] = [],
  limit: number = MATCHING_SHORTLIST_SIZE,
): ShortlistEntry[] {
  const preferencesHash = preferencesContentHash(preferences);
  const currentByJob = new Map(currentMatches.map((match) => [match.jobId, match]));

  const ranked: ShortlistEntry[] = [];
  for (const candidate of candidates) {
    const contentHash = jobContentHash(candidate.content);
    const current = currentByJob.get(candidate.jobId);
    if (
      current !== undefined &&
      current.preferencesHash === preferencesHash &&
      current.contentHash === contentHash
    ) {
      continue;
    }
    const relevance = relevanceScore(preferences, {
      title: candidate.content.title,
      description: candidate.content.description,
      skills: candidate.content.skills,
      location: candidate.content.location,
      employmentType: candidate.content.employmentType,
    });
    if (relevance === null) {
      continue;
    }
    ranked.push({
      jobId: candidate.jobId,
      createdAt: candidate.createdAt,
      content: candidate.content,
      contentHash,
      relevance,
    });
  }

  ranked.sort(
    (a, b) =>
      b.relevance - a.relevance ||
      b.createdAt.getTime() - a.createdAt.getTime() ||
      b.jobId.localeCompare(a.jobId),
  );
  return ranked.slice(0, limit);
}
