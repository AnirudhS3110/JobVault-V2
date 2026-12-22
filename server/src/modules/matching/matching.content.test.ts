import { describe, expect, it } from 'vitest';
import {
  jobContentHash,
  MAX_JOB_DESCRIPTION_CHARS,
  preferencesContentHash,
  toJobContent,
  toPreferencesContent,
  type JobContent,
  type PreferencesContent,
} from './matching.content.js';

const jobSource = {
  title: 'Backend Engineer',
  company: 'Acme',
  description: 'Build APIs with Node.js',
  location: 'Remote',
  employmentType: 'Full-time',
  experience: '2+ years',
  salary: '$100k',
  internshipDuration: null,
  skills: ['Node.js', 'MongoDB'],
};

const preferencesSource = {
  roles: ['Backend developer'],
  skills: ['Node.js'],
  experienceYears: 1.5,
  summary: 'Built a job tracker.',
  locations: ['Remote'],
  jobTypes: ['FULL_TIME' as const],
};

describe('content shape', () => {
  it('keeps only the fields sent to Gemini', () => {
    const jobWithExtras = {
      ...jobSource,
      _id: 'job-id',
      sourceUrl: 'https://example.com/job',
      visibility: 'PUBLIC',
      communityIds: ['c1'],
      closingDate: new Date('2027-01-01T00:00:00Z'),
      createdBy: 'user-id',
      createdAt: new Date(),
    };
    const content = toJobContent(jobWithExtras);

    expect(Object.keys(content).sort()).toEqual([
      'company',
      'description',
      'employmentType',
      'experience',
      'internshipDuration',
      'location',
      'salary',
      'skills',
      'title',
    ]);
    expect(content).toEqual(jobSource);

    const preferencesWithExtras = {
      ...preferencesSource,
      userId: 'user-id',
      updatedAt: new Date(),
    };
    const preferences = toPreferencesContent(preferencesWithExtras);
    expect(Object.keys(preferences).sort()).toEqual([
      'experienceYears',
      'jobTypes',
      'locations',
      'roles',
      'skills',
      'summary',
    ]);
    expect(preferences).toEqual(preferencesSource);
  });

  it('never sends contact emails or phone numbers to matching', () => {
    const job = {
      ...jobSource,
      contactEmails: ['hr@acme.example'],
      contactPhones: ['+91 98765 43210'],
    };
    const content = toJobContent(job);

    expect(JSON.stringify(content)).not.toContain('hr@acme.example');
    expect(JSON.stringify(content)).not.toContain('98765');
    expect(Object.keys(content)).not.toContain('contactEmails');
    expect(Object.keys(content)).not.toContain('contactPhones');
  });

  it('cuts job descriptions to 6000 characters, and nothing else', () => {
    expect(MAX_JOB_DESCRIPTION_CHARS).toBe(6000);
    const long = 'a'.repeat(6000) + 'TRAILING-MARKER';
    const content = toJobContent({ ...jobSource, description: long });

    expect(content.description).toBe('a'.repeat(6000));
    expect(content.description?.length).toBe(6000);
  });
});

describe('hashing', () => {
  it('produces stable SHA-256 hex hashes whatever the key order', () => {
    const a: JobContent = {
      title: 'Backend Engineer',
      company: 'Acme',
      description: 'Build APIs',
      location: null,
      employmentType: null,
      experience: null,
      salary: null,
      internshipDuration: null,
      skills: ['Node.js'],
    };
    const b: JobContent = {
      skills: ['Node.js'],
      internshipDuration: null,
      salary: null,
      experience: null,
      employmentType: null,
      location: null,
      description: 'Build APIs',
      company: 'Acme',
      title: 'Backend Engineer',
    };

    const hashA = jobContentHash(a);
    expect(hashA).toMatch(/^[0-9a-f]{64}$/);
    expect(jobContentHash(b)).toBe(hashA);
    expect(jobContentHash({ ...a, title: 'Backend Developer' })).not.toBe(hashA);

    const prefsA: PreferencesContent = {
      roles: ['Backend developer'],
      skills: ['Node.js'],
      experienceYears: 1,
      summary: null,
      locations: ['Remote'],
      jobTypes: ['FULL_TIME'],
    };
    const prefsB: PreferencesContent = {
      jobTypes: ['FULL_TIME'],
      locations: ['Remote'],
      summary: null,
      experienceYears: 1,
      skills: ['Node.js'],
      roles: ['Backend developer'],
    };
    const prefsHash = preferencesContentHash(prefsA);
    expect(prefsHash).toMatch(/^[0-9a-f]{64}$/);
    expect(preferencesContentHash(prefsB)).toBe(prefsHash);
    expect(preferencesContentHash({ ...prefsA, skills: ['MongoDB'] })).not.toBe(prefsHash);
  });

  it('does not change when visibility, communities or closing date change', () => {
    const base = {
      ...jobSource,
      visibility: 'PUBLIC',
      communityIds: [],
      closingDate: new Date('2027-01-01T00:00:00Z'),
    };
    const changed = {
      ...jobSource,
      visibility: 'COMMUNITY',
      communityIds: ['community-1', 'community-2'],
      closingDate: new Date('2028-06-30T00:00:00Z'),
    };

    expect(jobContentHash(toJobContent(base))).toBe(jobContentHash(toJobContent(changed)));
  });

  it('hashes the cut description, so trailing text beyond 6000 characters makes no difference', () => {
    const short = toJobContent({ ...jobSource, description: 'x'.repeat(6000) });
    const long = toJobContent({ ...jobSource, description: 'x'.repeat(6000) + 'extra' });

    expect(jobContentHash(long)).toBe(jobContentHash(short));
  });
});
