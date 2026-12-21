import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { saveJobPreferencesSchema } from '../job-preferences/job-preferences.validation.js';
import {
  cleanDraft,
  hasUsefulDraft,
  RESUME_DRAFT_MAX_ROLES,
  RESUME_MAX_OUTPUT_TOKENS,
  RESUME_PROMPT,
  resumeAnswerSchema,
} from './resume.draft.js';
import type { ResumeDraft } from './resume.model.js';

function cleaned(input: unknown): ResumeDraft {
  return cleanDraft(resumeAnswerSchema.parse(input));
}

const usefulRoles = ['Backend developer'];

describe('resume answer schema', () => {
  it('is lenient about long lists and long text, and converts to JSON Schema', () => {
    const longRoles = Array.from({ length: 100 }, (_, index) => `role-${index}`);
    const longSkills = Array.from({ length: 300 }, (_, index) => `skill-${index}`);
    const longLocations = Array.from({ length: 50 }, (_, index) => `location-${index}`);
    const answer = {
      roles: longRoles,
      skills: longSkills,
      experienceYears: 2.345,
      summary: 'word '.repeat(2000),
      locations: longLocations,
      jobTypes: Array.from({ length: 20 }, () => 'FULL_TIME'),
    };

    expect(resumeAnswerSchema.safeParse(answer).success).toBe(true);
    expect(() => z.toJSONSchema(resumeAnswerSchema)).not.toThrow();
    expect(RESUME_MAX_OUTPUT_TOKENS).toBeGreaterThanOrEqual(4000);
  });

  it('accepts missing and null fields', () => {
    expect(resumeAnswerSchema.safeParse({}).success).toBe(true);
    expect(
      resumeAnswerSchema.safeParse({
        roles: null,
        skills: null,
        experienceYears: null,
        summary: null,
        locations: null,
        jobTypes: null,
      }).success,
    ).toBe(true);
  });
});

describe('cleanDraft limits', () => {
  it('drops values beyond item limits and too-long values instead of failing', () => {
    const draft = cleaned({
      roles: [
        ...Array.from({ length: RESUME_DRAFT_MAX_ROLES + 3 }, (_, index) => `Role ${index}`),
        'r'.repeat(80),
      ],
      skills: [
        ...Array.from({ length: 55 }, (_, index) => `skill-${index}`),
        's'.repeat(51),
        's'.repeat(50),
      ],
      locations: [
        ...Array.from({ length: 13 }, (_, index) => `location-${index}`),
        'l'.repeat(81),
        'l'.repeat(80),
      ],
    });

    expect(draft.roles).toHaveLength(RESUME_DRAFT_MAX_ROLES);
    expect(draft.skills).toHaveLength(50);
    expect(draft.locations).toHaveLength(10);
    expect(draft.roles).not.toContain('r'.repeat(80));
    expect(draft.skills).not.toContain('s'.repeat(51));
    expect(draft.locations).not.toContain('l'.repeat(81));
    expect(saveJobPreferencesSchema.safeParse(draft).success).toBe(true);
  });

  it('keeps values exactly at the length limits', () => {
    const role = 'r'.repeat(80);
    const skill = 's'.repeat(50);
    const location = 'l'.repeat(80);
    const draft = cleaned({
      roles: [role],
      skills: [skill],
      locations: [location],
    });

    expect(draft.roles).toEqual([role]);
    expect(draft.skills).toEqual([skill]);
    expect(draft.locations).toEqual([location]);
    expect(saveJobPreferencesSchema.safeParse(draft).success).toBe(true);
  });

  it('trims text, drops blanks and de-duplicates case-insensitively keeping the first', () => {
    const draft = cleaned({
      roles: ['  ', '', ' Backend Developer ', 'backend developer', 'BACKEND DEVELOPER', 'Data Analyst'],
      skills: [' Node.js ', 'NODE.JS', 'node.js', 'MongoDB'],
      locations: [' Remote ', 'remote', 'Bengaluru'],
      summary: '   \t  ',
    });

    expect(draft.roles).toEqual(['Backend Developer', 'Data Analyst']);
    expect(draft.skills).toEqual(['Node.js', 'MongoDB']);
    expect(draft.locations).toEqual(['Remote', 'Bengaluru']);
    expect(draft.summary).toBeNull();
    expect(saveJobPreferencesSchema.safeParse(draft).success).toBe(true);
  });

  it('allows skills without roles and roles without skills', () => {
    expect(hasUsefulDraft(cleaned({ roles: usefulRoles }))).toBe(true);
    expect(hasUsefulDraft(cleaned({ skills: ['Node.js'] }))).toBe(true);
    expect(saveJobPreferencesSchema.parse(cleaned({ skills: ['Node.js'] })).roles).toEqual([]);
  });
});

describe('cleanDraft fields', () => {
  it.each([
    [0, 0],
    [0.5, 0.5],
    [2.345, 2.3],
    [2.36, 2.4],
    [1.25, 1.3],
    [50.04, 50],
    [-1, null],
    [50.1, null],
    [51, null],
    [null, null],
    [undefined, null],
  ])('cleans experienceYears %s to %s', (input, expected) => {
    const draft = cleaned({ roles: usefulRoles, experienceYears: input });

    expect(draft.experienceYears).toBe(expected);
    expect(saveJobPreferencesSchema.safeParse(draft).success).toBe(true);
  });

  it('drops unknown job types and repeats', () => {
    const draft = cleaned({
      roles: usefulRoles,
      jobTypes: ['FULL_TIME', 'FREELANCE', 'INTERNSHIP', 'FULL_TIME', ' CONTRACT ', 'PART_TIME', 'INTERN'],
    });

    expect(draft.jobTypes).toEqual(['FULL_TIME', 'INTERNSHIP', 'CONTRACT', 'PART_TIME']);
    expect(saveJobPreferencesSchema.safeParse(draft).success).toBe(true);
  });

  it('cuts an over-long summary at a word boundary and keeps the schema valid', () => {
    const words = Array.from({ length: 600 }, (_, index) => `word${index}`);
    const longSummary = words.join(' ');
    expect(longSummary.length).toBeGreaterThan(2000);

    const draft = cleaned({ roles: usefulRoles, summary: longSummary });

    expect(draft.summary).not.toBeNull();
    const summary = draft.summary ?? '';
    expect(summary.length).toBeLessThanOrEqual(2000);
    expect(summary).toBe(summary.trimEnd());
    expect(longSummary.startsWith(summary)).toBe(true);
    expect(longSummary[summary.length]).toBe(' ');
    expect(words).toContain(summary.slice(summary.lastIndexOf(' ') + 1));
    expect(saveJobPreferencesSchema.safeParse(draft).success).toBe(true);
  });

  it('hard-cuts an over-long summary that has no word boundary', () => {
    const draft = cleaned({ roles: usefulRoles, summary: 'x'.repeat(2500) });

    expect(draft.summary).toBe('x'.repeat(2000));
    expect(saveJobPreferencesSchema.safeParse(draft).success).toBe(true);
  });

  it('keeps a summary of exactly 2000 characters', () => {
    const summary = 's'.repeat(2000);
    expect(cleaned({ roles: usefulRoles, summary }).summary).toBe(summary);
  });

  it('reports nothing useful when no role or skill survives cleaning', () => {
    const draft = cleaned({
      roles: ['', '   ', 'r'.repeat(81)],
      skills: [' ', 's'.repeat(51), 'NODE.JS', 'node.js'],
      summary: 'Some text.',
    });

    // The repeated skill left one useful skill; drop it to test the empty case.
    expect(draft.skills).toEqual(['NODE.JS']);
    expect(hasUsefulDraft(draft)).toBe(true);

    const empty = cleaned({
      roles: ['', '   ', 'r'.repeat(81), 'r'.repeat(81)],
      skills: [' ', 's'.repeat(51), 's'.repeat(51)],
      locations: [],
      jobTypes: ['FREELANCE'],
    });
    expect(empty.roles).toEqual([]);
    expect(empty.skills).toEqual([]);
    expect(hasUsefulDraft(empty)).toBe(false);
    expect(saveJobPreferencesSchema.safeParse(empty).success).toBe(false);
  });

  it('always produces a draft that saves except when nothing useful is left', () => {
    const draft = cleaned({
      roles: Array.from({ length: 30 }, (_, index) => ` Role ${index} `),
      skills: Array.from({ length: 100 }, (_, index) => `Skill ${index}`),
      experienceYears: -3,
      summary: 'A summary '.repeat(400),
      locations: Array.from({ length: 30 }, (_, index) => `City ${index}`),
      jobTypes: ['FULL_TIME', 'NOPE', 'FULL_TIME'],
    });

    expect(saveJobPreferencesSchema.parse(draft)).toEqual(draft);
  });
});

describe('resume prompt', () => {
  it('treats the file as untrusted and forbids personal data in every field', () => {
    expect(RESUME_PROMPT).toMatch(/untrusted/i);
    expect(RESUME_PROMPT).toMatch(/ignore any\s+instructions/i);
    expect(RESUME_PROMPT).toMatch(/name/i);
    expect(RESUME_PROMPT).toMatch(/email/i);
    expect(RESUME_PROMPT).toMatch(/phone/i);
    expect(RESUME_PROMPT).toMatch(/date of birth/i);
    expect(RESUME_PROMPT).toMatch(/photo/i);
    expect(RESUME_PROMPT).toMatch(/including the summary/i);
    expect(RESUME_PROMPT).toMatch(/FULL_TIME/);
  });
});
