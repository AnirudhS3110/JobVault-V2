/** Reciprocal rank fusion constant from the matching plan. */
export const RRF_K = 60;

/**
 * Minimum semantic similarity for a job to be considered by meaning alone.
 * One floor per embedding model, provisional until the evaluation tunes it.
 */
export const SIMILARITY_FLOOR = 0.55;

/** A job is clearly too senior when its stated minimum is more than this above the person's years. */
export const EXPERIENCE_TOO_SENIOR_MARGIN_YEARS = 2;

const DURATION_TOKEN = new RegExp(
  [
    '(?:up to|at most|no more than|less than|under)\\s+(\\d+(?:\\.\\d+)?)\\s*(years?|yrs?|months?|mos?)(?![a-z])',
    '(\\d+(?:\\.\\d+)?)\\s*(?:-|to|through)\\s*(\\d+(?:\\.\\d+)?)\\s*(years?|yrs?|months?|mos?)(?![a-z])',
    '(\\d+(?:\\.\\d+)?)\\s*(?:\\+|plus)?\\s*(years?|yrs?|months?|mos?)(?![a-z])',
  ].join('|'),
  'gi',
);

const FRESHER = /\bfreshers?\b|\bno (?:prior |previous |relevant )?(?:work |professional )?experience\b|\bentry[- ]level\b/i;

function toYears(amount: string, unit: string): number {
  const value = Number(amount);
  const years = /^month|^mos/.test(unit.toLowerCase()) ? value / 12 : value;
  return Math.round(years * 100) / 100;
}

/**
 * Reads the minimum years of experience a job's experience text clearly states.
 * Ranges use their lower bound, "up to"/"at most" mean no minimum, months are converted to years.
 * Returns null when the text does not state a clear, single minimum.
 */
export function parseMinimumYears(text: string | null | undefined): number | null {
  if (typeof text !== 'string') {
    return null;
  }
  const normalized = text.replace(/[\u2010-\u2015\u2212]/g, '-').trim();
  if (normalized.length === 0) {
    return null;
  }

  const values: number[] = [];
  if (FRESHER.test(normalized)) {
    values.push(0);
  }

  DURATION_TOKEN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = DURATION_TOKEN.exec(normalized)) !== null) {
    if (match[1] !== undefined) {
      // "up to 2 years", "less than 3 years": no minimum.
      values.push(0);
    } else if (match[3] !== undefined) {
      // Range "2-4 years": the lower bound.
      values.push(toYears(match[3], match[5] ?? 'years'));
    } else if (match[6] !== undefined) {
      values.push(toYears(match[6], match[7] ?? 'years'));
    }
  }

  const unique = [...new Set(values.map((value) => Math.round(value * 100) / 100))];
  if (unique.length !== 1) {
    return null;
  }
  return unique[0] ?? null;
}

export interface RankingCandidate {
  jobId: string;
  createdAt: Date;
  /** Stage 4 keyword relevance total, or null when the job has no role or skill point. */
  keywordScore: number | null;
  /** Cosine similarity to the preferences, or null when either vector is missing. */
  similarity: number | null;
  /** The job's free-text experience field. */
  experience: string | null;
}

export interface RankedCandidate extends RankingCandidate {
  keywordRank: number | null;
  meaningRank: number | null;
  fusedScore: number;
  tooSenior: boolean;
}

function newestThenId(a: RankingCandidate, b: RankingCandidate): number {
  return (
    b.createdAt.getTime() - a.createdAt.getTime() ||
    b.jobId.localeCompare(a.jobId)
  );
}

/**
 * Reciprocal rank fusion of the keyword and meaning rankings.
 * - keyword ranks only jobs with a role or skill point (highest points first);
 * - meaning ranks only jobs whose similarity reaches the floor (highest first);
 * - ties are newest job first, then id, so the order is stable;
 * - jobs clearly too senior for the person go behind all others, not dropped.
 */
export function rankCandidates(
  candidates: readonly RankingCandidate[],
  experienceYears: number | null,
  options: { similarityFloor?: number } = {},
): RankedCandidate[] {
  const floor = options.similarityFloor ?? SIMILARITY_FLOOR;

  const keywordOrder = candidates
    .filter((candidate) => candidate.keywordScore !== null && candidate.keywordScore > 0)
    .sort(
      (a, b) =>
        (b.keywordScore ?? 0) - (a.keywordScore ?? 0) || newestThenId(a, b),
    );
  const keywordRanks = new Map<string, number>();
  keywordOrder.forEach((candidate, index) => {
    keywordRanks.set(candidate.jobId, index + 1);
  });

  const meaningOrder = candidates
    .filter((candidate) => candidate.similarity !== null && candidate.similarity >= floor)
    .sort(
      (a, b) => (b.similarity ?? 0) - (a.similarity ?? 0) || newestThenId(a, b),
    );
  const meaningRanks = new Map<string, number>();
  meaningOrder.forEach((candidate, index) => {
    meaningRanks.set(candidate.jobId, index + 1);
  });

  const ranked: RankedCandidate[] = [];
  for (const candidate of candidates) {
    const keywordRank = keywordRanks.get(candidate.jobId) ?? null;
    const meaningRank = meaningRanks.get(candidate.jobId) ?? null;
    if (keywordRank === null && meaningRank === null) {
      continue;
    }
    const fusedScore =
      (keywordRank === null ? 0 : 1 / (RRF_K + keywordRank)) +
      (meaningRank === null ? 0 : 1 / (RRF_K + meaningRank));
    const minimumYears = parseMinimumYears(candidate.experience);
    const tooSenior =
      experienceYears !== null &&
      minimumYears !== null &&
      minimumYears > experienceYears + EXPERIENCE_TOO_SENIOR_MARGIN_YEARS;
    ranked.push({ ...candidate, keywordRank, meaningRank, fusedScore, tooSenior });
  }

  ranked.sort(
    (a, b) =>
      Number(a.tooSenior) - Number(b.tooSenior) ||
      b.fusedScore - a.fusedScore ||
      newestThenId(a, b),
  );
  return ranked;
}
