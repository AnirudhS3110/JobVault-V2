import { describe, expect, it } from 'vitest';
import type { JobRequirement, RequirementImportance, RequirementResult } from './job-match.model.js';
import { scoreRequirements } from './matching.score.js';

function req(
  importance: RequirementImportance = 'MUST',
  result: RequirementResult = 'MET',
): JobRequirement {
  return { text: 'requirement', importance, result };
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
