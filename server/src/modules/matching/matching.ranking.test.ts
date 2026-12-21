import { describe, expect, it } from 'vitest';
import {
  parseMinimumYears,
  rankCandidates,
  RRF_K,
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
  it('fuses keyword and meaning ranks by hand with reciprocal rank fusion', () => {
    const candidates = [
      candidate('J1', {
        keywordScore: 10,
        similarity: 0.9,
        createdAt: new Date('2026-12-21T10:00:00Z'),
      }),
      candidate('J2', { keywordScore: 8, similarity: 0.7 }),
      candidate('J3', { keywordScore: 5 }),
      candidate('J4', { similarity: 0.8 }),
      candidate('J5', { similarity: 0.6 }),
      candidate('J6', { similarity: 0.2 }),
    ];

    const ranked = rankCandidates(candidates, null);
    expect(ranked.map((entry) => entry.jobId)).toEqual(['J1', 'J2', 'J4', 'J3', 'J5']);

    const byId = new Map(ranked.map((entry) => [entry.jobId, entry]));
    expect(byId.get('J1')).toMatchObject({ keywordRank: 1, meaningRank: 1 });
    expect(byId.get('J2')).toMatchObject({ keywordRank: 2, meaningRank: 3 });
    expect(byId.get('J3')).toMatchObject({ keywordRank: 3, meaningRank: null });
    expect(byId.get('J4')).toMatchObject({ keywordRank: null, meaningRank: 2 });
    expect(byId.get('J5')).toMatchObject({ keywordRank: null, meaningRank: 4 });
    expect(byId.get('J6')).toBeUndefined();

    expect(byId.get('J1')?.fusedScore).toBeCloseTo(1 / (RRF_K + 1) + 1 / (RRF_K + 1));
    expect(byId.get('J2')?.fusedScore).toBeCloseTo(1 / (RRF_K + 2) + 1 / (RRF_K + 3));
    expect(byId.get('J3')?.fusedScore).toBeCloseTo(1 / (RRF_K + 3));
    expect(byId.get('J4')?.fusedScore).toBeCloseTo(1 / (RRF_K + 2));
  });

  it('uses the similarity floor for jobs without keyword points and keeps keyword jobs below it', () => {
    expect(SIMILARITY_FLOOR).toBe(0.55);
    const ranked = rankCandidates(
      [
        candidate('below-no-keyword', { similarity: 0.54 }),
        candidate('at-floor', {
          similarity: 0.55,
          createdAt: new Date('2026-12-21T12:00:00Z'),
        }),
        candidate('below-with-keyword', { keywordScore: 3, similarity: 0.2 }),
      ],
      null,
    );

    expect(ranked.map((entry) => entry.jobId)).toEqual(['at-floor', 'below-with-keyword']);
    expect(ranked.find((entry) => entry.jobId === 'below-with-keyword')?.meaningRank).toBeNull();
  });

  it('breaks equal fused scores newest first, then by id', () => {
    const newer = candidate('job-new', {
      keywordScore: 8,
      similarity: 0.9,
      createdAt: new Date('2026-12-21T12:00:00Z'),
    });
    const older = candidate('job-old', {
      keywordScore: 10,
      similarity: 0.8,
      createdAt: new Date('2026-12-21T10:00:00Z'),
    });
    const ranked = rankCandidates([older, newer], null);
    expect(ranked[0]?.fusedScore).toBeCloseTo(ranked[1]?.fusedScore ?? 0);
    expect(ranked.map((entry) => entry.jobId)).toEqual(['job-new', 'job-old']);

    const sameTimeA = candidate('job-a', {
      keywordScore: 8,
      similarity: 0.9,
      createdAt: new Date('2026-12-21T12:00:00Z'),
    });
    const sameTimeB = candidate('job-b', {
      keywordScore: 10,
      similarity: 0.8,
      createdAt: new Date('2026-12-21T12:00:00Z'),
    });
    expect(rankCandidates([sameTimeA, sameTimeB], null).map((entry) => entry.jobId)).toEqual([
      'job-b',
      'job-a',
    ]);
  });

  it('puts clearly too senior jobs behind all others but still includes them', () => {
    const ranked = rankCandidates(
      [
        candidate('senior', {
          keywordScore: 20,
          similarity: 0.95,
          experience: '4+ years',
        }),
        candidate('junior-strong', {
          keywordScore: 10,
          similarity: 0.8,
          experience: '3+ years',
        }),
        candidate('junior-weak', {
          keywordScore: 3,
          similarity: 0.6,
          experience: 'Fresher',
        }),
        candidate('unclear', {
          keywordScore: 2,
          similarity: null,
          experience: 'Experience preferred',
        }),
      ],
      1,
    );

    expect(ranked.map((entry) => entry.jobId)).toEqual([
      'junior-strong',
      'junior-weak',
      'unclear',
      'senior',
    ]);
    expect(ranked.find((entry) => entry.jobId === 'senior')?.tooSenior).toBe(true);
    expect(ranked.find((entry) => entry.jobId === 'junior-strong')?.tooSenior).toBe(false);
  });

  it('does not mark jobs too senior when the person has not entered their years', () => {
    const ranked = rankCandidates(
      [candidate('senior', { keywordScore: 5, experience: '10+ years' })],
      null,
    );
    expect(ranked[0]?.tooSenior).toBe(false);
  });
});
