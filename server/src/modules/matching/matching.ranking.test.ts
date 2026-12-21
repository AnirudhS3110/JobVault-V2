import { describe, expect, it } from 'vitest';
import {
  parseMinimumYears,
  rankCandidates,
  SIMILARITY_FLOOR,
  type RankingCandidate,
} from './matching.ranking.js';

function candidate(
  jobId: string,
  options: Partial<Omit<RankingCandidate, 'jobId'>> = {},
): RankingCandidate {
  return {
    jobId,
    createdAt: new Date('2026-12-21T10:00:00Z'),
    keywordScore: null,
    similarity: null,
    experience: null,
    ...options,
  };
}

describe('parseMinimumYears', () => {
  it.each([
    ['3+ years', 3],
    ['2-4 yrs', 2],
    ['2 to 4 years', 2],
    ['minimum 5 years', 5],
    ['Fresher', 0],
    ['0-1 years', 0],
    ['up to 2 years', 0],
    ['6 months', 0.5],
    ['3.5+ years', 3.5],
    ['3 years', 3],
    ['At least 2 years of experience', 2],
    ['1-3 years', 1],
    ['2–4 years', 2],
    ['18 months', 1.5],
    ['No experience required', 0],
  ])('reads %s as %s', (text, expected) => {
    expect(parseMinimumYears(text)).toBe(expected);
  });

  it.each([
    null,
    undefined,
    '',
    'Experience preferred',
    'Bachelor degree required',
    'Good communication skills',
    '3',
    '3 years of Node.js or 5 years of Python',
    'Not specified',
  ])('returns null for unclear text %s', (text) => {
    expect(parseMinimumYears(text)).toBeNull();
  });
});

describe('rankCandidates', () => {
  it('uses a similarity floor of 0.65', () => {
    expect(SIMILARITY_FLOOR).toBe(0.65);
  });

  it('orders jobs with vectors by similarity alone and leaves out those below the floor', () => {
    const ranked = rankCandidates(
      [
        candidate('low-keyword-high-meaning', { keywordScore: 1, similarity: 0.9 }),
        candidate('high-keyword-medium-meaning', { keywordScore: 100, similarity: 0.7 }),
        candidate('at-floor', { keywordScore: null, similarity: 0.65 }),
        candidate('below-floor', { keywordScore: 500, similarity: 0.649 }),
        candidate('just-below', { keywordScore: 5, similarity: 0.2 }),
      ],
      null,
    );

    expect(ranked.map((entry) => entry.jobId)).toEqual([
      'low-keyword-high-meaning',
      'high-keyword-medium-meaning',
      'at-floor',
    ]);
  });

  it('places jobs without a vector between the vector jobs at the position their keyword points give them', () => {
    const ranked = rankCandidates(
      [
        // Meaning order of the vector jobs: A (0.90), C (0.80), E (0.70).
        candidate('A', { similarity: 0.9, keywordScore: 5 }),
        candidate('C', { similarity: 0.8, keywordScore: 100 }),
        candidate('E', { similarity: 0.7, keywordScore: 1 }),
        // Keyword order over all scored jobs: C (100), B (9), A (5), D (4), E (1).
        // B has no vector and is inserted at position 1; D at position 3.
        candidate('B', { similarity: null, keywordScore: 9 }),
        candidate('D', { similarity: null, keywordScore: 4 }),
        // No vector and no keyword point: left out.
        candidate('F', { similarity: null, keywordScore: null }),
        // Below the floor: left out even without a keyword score.
        candidate('G', { similarity: 0.1, keywordScore: null }),
      ],
      null,
    );

    expect(ranked.map((entry) => entry.jobId)).toEqual(['A', 'B', 'C', 'D', 'E']);
  });

  it('places a job without a vector first when its keyword points rank it first', () => {
    const ranked = rankCandidates(
      [
        candidate('meaning-first', { similarity: 0.95, keywordScore: 3 }),
        candidate('no-vector-top-keywords', { similarity: null, keywordScore: 20 }),
        candidate('meaning-second', { similarity: 0.8, keywordScore: 1 }),
      ],
      null,
    );

    expect(ranked.map((entry) => entry.jobId)).toEqual([
      'no-vector-top-keywords',
      'meaning-first',
      'meaning-second',
    ]);
  });

  it('orders all jobs by keywords alone when the preferences have no vector', () => {
    const ranked = rankCandidates(
      [
        candidate('strong-keywords', { keywordScore: 10, similarity: 0.1 }),
        candidate('newer-same-points', {
          keywordScore: 5,
          similarity: 0.99,
          createdAt: new Date('2026-12-21T12:00:00Z'),
        }),
        candidate('older-same-points', {
          keywordScore: 5,
          similarity: 0.95,
          createdAt: new Date('2026-12-21T10:00:00Z'),
        }),
        candidate('no-keyword-points', { keywordScore: null, similarity: 0.99 }),
      ],
      null,
      { hasPreferencesVector: false },
    );

    expect(ranked.map((entry) => entry.jobId)).toEqual([
      'strong-keywords',
      'newer-same-points',
      'older-same-points',
    ]);
  });

  it('breaks equal similarity and equal keyword points newest first, then by id', () => {
    const newer = candidate('job-new', {
      similarity: 0.9,
      createdAt: new Date('2026-12-21T12:00:00Z'),
    });
    const older = candidate('job-old', {
      similarity: 0.9,
      createdAt: new Date('2026-12-21T10:00:00Z'),
    });
    expect(rankCandidates([older, newer], null).map((entry) => entry.jobId)).toEqual([
      'job-new',
      'job-old',
    ]);

    const sameTimeA = candidate('job-a', {
      keywordScore: 8,
      createdAt: new Date('2026-12-21T12:00:00Z'),
    });
    const sameTimeB = candidate('job-b', {
      keywordScore: 8,
      createdAt: new Date('2026-12-21T12:00:00Z'),
    });
    expect(
      rankCandidates([sameTimeA, sameTimeB], null, { hasPreferencesVector: false }).map(
        (entry) => entry.jobId,
      ),
    ).toEqual(['job-b', 'job-a']);
  });

  it('keeps the relative order of equal items stable', () => {
    const first = candidate('first', { similarity: 0.8 });
    const second = candidate('second', { similarity: 0.8 });
    // Same time: id decides, descending.
    expect(rankCandidates([first, second], null).map((entry) => entry.jobId)).toEqual([
      'second',
      'first',
    ]);
  });

  it('puts clearly too senior jobs behind all others but still includes them', () => {
    const ranked = rankCandidates(
      [
        candidate('senior', { similarity: 0.95, experience: '4+ years' }),
        candidate('junior-strong', { similarity: 0.8, experience: '3+ years' }),
        candidate('junior-weak', { similarity: 0.7, experience: 'Fresher' }),
        candidate('unclear-keyword', {
          similarity: null,
          keywordScore: 3,
          experience: 'Experience preferred',
        }),
      ],
      1,
    );

    // The only job without a vector has keyword rank 0, so it is placed first; the too-senior
    // vector job goes behind all others.
    expect(ranked.map((entry) => entry.jobId)).toEqual([
      'unclear-keyword',
      'junior-strong',
      'junior-weak',
      'senior',
    ]);
    expect(ranked.find((entry) => entry.jobId === 'senior')?.tooSenior).toBe(true);
    expect(ranked.find((entry) => entry.jobId === 'junior-strong')?.tooSenior).toBe(false);
  });

  it('does not mark jobs too senior when the person has not entered their years', () => {
    const ranked = rankCandidates(
      [candidate('senior', { similarity: 0.8, experience: '10+ years' })],
      null,
    );
    expect(ranked[0]?.tooSenior).toBe(false);
  });
});
