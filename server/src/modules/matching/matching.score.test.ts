import { describe, expect, it } from 'vitest';
import type { RequirementImportance, RequirementResult } from './job-match.model.js';
import {
  scoreMatchRequirements,
  scoreRequirements,
  type RequirementScoreInput,
} from './matching.score.js';

function req(
  importance: RequirementImportance = 'MUST',
  result: RequirementResult = 'MET',
  extra: Partial<RequirementScoreInput> = {},
): RequirementScoreInput {
  return { text: 'requirement', importance, result, ...extra };
}

function yearsReq(
  minimumYears: number | undefined,
  options: {
    importance?: RequirementImportance;
    result?: RequirementResult;
    asksExperience?: boolean;
    text?: string;
  } = {},
): RequirementScoreInput {
  return {
    text: options.text ?? 'years of experience',
    importance: options.importance ?? 'MUST',
    result: options.result ?? 'MET',
    ...(options.asksExperience !== undefined && { asksExperience: options.asksExperience }),
    ...(minimumYears !== undefined && { minimumYears }),
  };
}

describe('scoreRequirements', () => {
  it('gives 100 when all requirements are met and 0 when none are', () => {
    expect(scoreRequirements([req(), req('NICE'), req()])).toBe(100);
    expect(
      scoreRequirements([req('MUST', 'MISSING'), req('NICE', 'MISSING'), req('MUST', 'MISSING')]),
    ).toBe(0);
  });

  it('weighs MUST 2 and NICE 1 and PARTLY 0.5', () => {
    // MUST met = 2, NICE missing = 0, MUST partly = 1 -> 3 / 5 = 60.
    expect(
      scoreRequirements([
        req('MUST', 'MET'),
        req('NICE', 'MISSING'),
        req('MUST', 'PARTLY'),
      ]),
    ).toBe(60);
    // MUST partly (2*0.5=1), MUST missing (0), MUST missing (0) -> 1/6 -> 16.67 -> 17.
    expect(
      scoreRequirements([
        req('MUST', 'PARTLY'),
        req('MUST', 'MISSING'),
        req('MUST', 'MISSING'),
      ]),
    ).toBe(17);
  });

  it('rounds to the nearest whole percentage', () => {
    // NICE met = 1, MUST missing = 0, MUST missing = 0 -> 1/5 = 20.
    expect(scoreRequirements([req('NICE'), req('MUST', 'MISSING'), req('MUST', 'MISSING')])).toBe(20);
    // MUST met = 2, NICE missing = 0, NICE missing = 0 -> 2/4 = 50.
    expect(scoreRequirements([req('MUST'), req('NICE', 'MISSING'), req('NICE', 'MISSING')])).toBe(50);
    // 2 MUST met (4), 1 NICE partly (0.5) -> 4.5/5 = 90.
    expect(scoreRequirements([req('MUST'), req('MUST'), req('NICE', 'PARTLY')])).toBe(90);
  });

  it('returns null for fewer than 3 requirements', () => {
    expect(scoreRequirements([])).toBeNull();
    expect(scoreRequirements([req()])).toBeNull();
    expect(scoreRequirements([req(), req()])).toBeNull();
    expect(scoreRequirements([req(), req(), req()])).not.toBeNull();
  });
});

describe('experience rules in scoring', () => {
  const threeRequirements = (minimumYears: number) => [
    req(),
    req(),
    yearsReq(minimumYears, { text: '3+ years' }),
  ];

  it('caps a must-have more than one year short at 59 (0 years against 3+)', () => {
    const result = scoreMatchRequirements(threeRequirements(3), 0);
    expect(result).toEqual({ score: 59, limitedByExperience: true });
  });

  it('caps a must-have up to one year short at 79 (2 years against 3)', () => {
    const result = scoreMatchRequirements(threeRequirements(3), 2);
    expect(result).toEqual({ score: 79, limitedByExperience: true });
  });

  it('keeps the reading when the person has the stated years (3 against 3)', () => {
    expect(scoreMatchRequirements(threeRequirements(3), 3)).toEqual({
      score: 100,
      limitedByExperience: false,
    });
  });

  it('leaves everything unchanged when years were not entered', () => {
    expect(scoreMatchRequirements(threeRequirements(3), null)).toEqual({
      score: 100,
      limitedByExperience: false,
    });
  });

  it('lowers a nice-to-have result without applying a must-have cap', () => {
    const result = scoreMatchRequirements(
      [req(), req(), yearsReq(3, { importance: 'NICE', text: '3+ years' })],
      0,
    );
    // Two must-haves met (4 of 5); the nice-to-have is missing but there is no 59 cap.
    expect(result.score).toBe(80);
    expect(result.limitedByExperience).toBe(true);
  });

  it('keeps a missing result when the years are met but a skill is lacking', () => {
    const result = scoreMatchRequirements(
      [
        req(),
        req(),
        yearsReq(2, { result: 'MISSING', text: '2 years of Kubernetes' }),
      ],
      5,
    );
    // Gemini's MISSING stays, and experience does not lower it further.
    expect(result).toEqual({
      score: scoreRequirements([req(), req(), req('MUST', 'MISSING')], null),
      limitedByExperience: false,
    });
  });

  it('uses the strictest cap when several must-have experience requirements are short', () => {
    const result = scoreMatchRequirements(
      [
        req(),
        req(),
        yearsReq(3, { text: '3+ years' }),
        yearsReq(2, { text: '2+ years' }),
        req('NICE'),
      ],
      1,
    );
    // Raw with lowered results is 67; more than one year short caps it at 59.
    expect(result.score).toBe(59);
    expect(result.limitedByExperience).toBe(true);
  });

  it('ignores a wrong or missing minimum from Gemini', () => {
    for (const bad of [
      yearsReq(undefined),
      yearsReq(-1),
      yearsReq(51),
      yearsReq(Number.NaN),
      yearsReq(3, { asksExperience: false }),
    ]) {
      expect(scoreMatchRequirements([req(), req(), bad], 0)).toEqual({
        score: 100,
        limitedByExperience: false,
      });
    }
  });

  it('keeps a score already below the cap below the cap', () => {
    const result = scoreMatchRequirements(
      [
        req('MUST', 'MISSING'),
        req('MUST', 'MISSING'),
        yearsReq(3),
        req('NICE', 'MET'),
      ],
      0,
    );
    // 1 of 7 weight, well below 59: the cap does not raise it.
    expect(result.score).toBe(14);
    expect(result.limitedByExperience).toBe(true);
  });
});
