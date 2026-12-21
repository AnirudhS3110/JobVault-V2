import { describe, expect, it } from 'vitest';
import { saveJobPreferencesSchema } from './job-preferences.validation.js';

const minimal = { roles: ['Backend developer'] };

function issuePaths(input: unknown): string[] {
  const result = saveJobPreferencesSchema.safeParse(input);
  return result.success ? [] : result.error.issues.map((issue) => issue.path.join('.'));
}

describe('saveJobPreferencesSchema', () => {
  it('accepts a minimal record and fills missing fields with empty values', () => {
    expect(saveJobPreferencesSchema.parse(minimal)).toEqual({
      roles: ['Backend developer'],
      skills: [],
      experienceYears: null,
      summary: null,
      locations: [],
      jobTypes: [],
    });
  });

  it('accepts a full record', () => {
    const input = {
      roles: ['Backend developer'],
      skills: ['Node.js', 'MongoDB'],
      experienceYears: 0.5,
      summary: 'Final-year B.Tech student. Built a job tracker with Express.',
      locations: ['Bengaluru', 'Remote'],
      jobTypes: ['FULL_TIME', 'INTERNSHIP'],
    };

    expect(saveJobPreferencesSchema.parse(input)).toEqual(input);
  });

  it('accepts skills without roles', () => {
    expect(saveJobPreferencesSchema.parse({ skills: ['Node.js'] }).roles).toEqual([]);
  });

  it('ignores unknown fields', () => {
    const parsed = saveJobPreferencesSchema.parse({
      ...minimal,
      userId: '665f1c2e9b1e8a0012345678',
      _id: '665f1c2e9b1e8a0012345679',
      createdAt: '2026-12-21T10:00:00.000Z',
      extra: true,
    });

    expect(parsed).toEqual({
      roles: ['Backend developer'],
      skills: [],
      experienceYears: null,
      summary: null,
      locations: [],
      jobTypes: [],
    });
  });

  it('requires at least one role or skill, reporting the issue on roles', () => {
    expect(issuePaths({})).toContain('roles');
    expect(issuePaths({ roles: [], skills: [] })).toContain('roles');
    expect(saveJobPreferencesSchema.safeParse({ roles: [], skills: ['Node.js'] }).success).toBe(true);
  });

  it('trims text and turns an empty summary into null', () => {
    const parsed = saveJobPreferencesSchema.parse({
      roles: ['  Backend developer  '],
      skills: ['  Node.js  '],
      summary: '   ',
      locations: ['  Remote  '],
    });

    expect(parsed.roles).toEqual(['Backend developer']);
    expect(parsed.skills).toEqual(['Node.js']);
    expect(parsed.locations).toEqual(['Remote']);
    expect(parsed.summary).toBeNull();
    expect(saveJobPreferencesSchema.parse({ ...minimal, summary: '' }).summary).toBeNull();
    expect(saveJobPreferencesSchema.parse({ ...minimal, summary: null }).summary).toBeNull();
  });

  it('de-duplicates roles, skills and locations case-insensitively, keeping the first', () => {
    const parsed = saveJobPreferencesSchema.parse({
      roles: [' Backend Developer ', 'backend developer', 'BACKEND DEVELOPER', 'Frontend Developer'],
      skills: [' Node.js ', 'NODE.JS', 'node.js', 'MongoDB'],
      locations: [' Remote ', 'remote', 'Bengaluru'],
    });

    expect(parsed.roles).toEqual(['Backend Developer', 'Frontend Developer']);
    expect(parsed.skills).toEqual(['Node.js', 'MongoDB']);
    expect(parsed.locations).toEqual(['Remote', 'Bengaluru']);
  });

  it('rejects blank-only entries', () => {
    expect(saveJobPreferencesSchema.safeParse({ roles: [''] }).success).toBe(false);
    expect(saveJobPreferencesSchema.safeParse({ roles: ['   '] }).success).toBe(false);
    expect(saveJobPreferencesSchema.safeParse({ skills: [''] }).success).toBe(false);
    expect(saveJobPreferencesSchema.safeParse({ skills: [' \t '] }).success).toBe(false);
    expect(saveJobPreferencesSchema.safeParse({ ...minimal, locations: ['  '] }).success).toBe(false);
  });

  it('enforces the roles limits', () => {
    const tenRoles = Array.from({ length: 10 }, (_, i) => `role-${i}`);
    const elevenRoles = Array.from({ length: 11 }, (_, i) => `role-${i}`);

    expect(saveJobPreferencesSchema.safeParse({ roles: tenRoles }).success).toBe(true);
    expect(saveJobPreferencesSchema.safeParse({ roles: elevenRoles }).success).toBe(false);
    expect(saveJobPreferencesSchema.safeParse({ roles: ['r'.repeat(80)] }).success).toBe(true);
    expect(saveJobPreferencesSchema.safeParse({ roles: ['r'.repeat(81)] }).success).toBe(false);
  });

  it('enforces the skills limits', () => {
    const fiftySkills = Array.from({ length: 50 }, (_, i) => `skill-${i}`);
    const fiftyOneSkills = Array.from({ length: 51 }, (_, i) => `skill-${i}`);

    expect(saveJobPreferencesSchema.safeParse({ skills: fiftySkills }).success).toBe(true);
    expect(saveJobPreferencesSchema.safeParse({ skills: fiftyOneSkills }).success).toBe(false);
    expect(saveJobPreferencesSchema.safeParse({ ...minimal, skills: ['s'.repeat(50)] }).success).toBe(
      true,
    );
    expect(saveJobPreferencesSchema.safeParse({ ...minimal, skills: ['s'.repeat(51)] }).success).toBe(
      false,
    );
  });

  it('enforces the locations limits', () => {
    const tenLocations = Array.from({ length: 10 }, (_, i) => `location-${i}`);
    const elevenLocations = Array.from({ length: 11 }, (_, i) => `location-${i}`);

    expect(saveJobPreferencesSchema.safeParse({ ...minimal, locations: tenLocations }).success).toBe(
      true,
    );
    expect(
      saveJobPreferencesSchema.safeParse({ ...minimal, locations: elevenLocations }).success,
    ).toBe(false);
    expect(
      saveJobPreferencesSchema.safeParse({ ...minimal, locations: ['l'.repeat(80)] }).success,
    ).toBe(true);
    expect(
      saveJobPreferencesSchema.safeParse({ ...minimal, locations: ['l'.repeat(81)] }).success,
    ).toBe(false);
  });

  it('enforces the summary limit', () => {
    expect(
      saveJobPreferencesSchema.safeParse({ ...minimal, summary: 's'.repeat(2000) }).success,
    ).toBe(true);
    expect(
      saveJobPreferencesSchema.safeParse({ ...minimal, summary: 's'.repeat(2001) }).success,
    ).toBe(false);
  });

  it.each([0, 0.5, 50, null, 0.1, 0.3, 1.1, 2.3])('accepts experienceYears %s', (experienceYears) => {
    expect(
      saveJobPreferencesSchema.parse({ ...minimal, experienceYears }).experienceYears,
    ).toBe(experienceYears);
  });

  it.each([-1, 50.1, 1.25, 0.05, '3', Number.NaN, Number.POSITIVE_INFINITY])(
    'rejects experienceYears %s',
    (experienceYears) => {
      expect(
        saveJobPreferencesSchema.safeParse({ ...minimal, experienceYears }).success,
      ).toBe(false);
    },
  );

  it('accepts all job types and drops repeats', () => {
    const parsed = saveJobPreferencesSchema.parse({
      ...minimal,
      jobTypes: ['FULL_TIME', 'PART_TIME', 'INTERNSHIP', 'CONTRACT', 'FULL_TIME'],
    });

    expect(parsed.jobTypes).toEqual(['FULL_TIME', 'PART_TIME', 'INTERNSHIP', 'CONTRACT']);
    expect(saveJobPreferencesSchema.safeParse({ ...minimal, jobTypes: [] }).success).toBe(true);
  });

  it('rejects an unknown job type', () => {
    expect(saveJobPreferencesSchema.safeParse({ ...minimal, jobTypes: ['FREELANCE'] }).success).toBe(
      false,
    );
  });
});
