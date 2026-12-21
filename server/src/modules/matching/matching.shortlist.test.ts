import { describe, expect, it } from 'vitest';
import type { JobContent, PreferencesContent } from './matching.content.js';
import {
  buildTermRegExp,
  containsTerm,
  createRelevanceScorer,
  IGNORED_ROLE_WORDS,
  relevanceScore,
} from './matching.shortlist.js';

function prefs(overrides: Partial<PreferencesContent> = {}): PreferencesContent {
  return {
    roles: ['Backend developer'],
    skills: [],
    experienceYears: null,
    summary: null,
    locations: [],
    jobTypes: [],
    ...overrides,
  };
}

function content(overrides: Partial<JobContent> = {}): JobContent {
  return {
    title: 'Backend Engineer',
    company: 'Acme',
    description: null,
    location: null,
    employmentType: null,
    experience: null,
    salary: null,
    internshipDuration: null,
    skills: [],
    ...overrides,
  };
}



describe('whole-word matching', () => {
  it.each([
    ['C', 'C Developer', true],
    ['C', 'C++ Developer', false],
    ['C', 'C# Developer', false],
    ['C++', 'C++ Developer', true],
    ['C++', 'C Developer', false],
    ['C#', 'C# Developer', true],
    ['.NET', '.NET Developer', true],
    ['.NET', 'ASP.NET Developer', false],
    ['Node.js', 'Node.js Developer', true],
    ['Node.js', 'Nodexjs Developer', false],
    ['Node.js', 'Node.jsx Developer', false],
    ['Go', 'Go Developer', true],
    ['Go', 'Google Developer', false],
    ['R', 'R Developer', true],
    ['R', 'React Developer', false],
    ['Java', 'JavaScript Developer', false],
    ['Java', 'Java Developer', true],
    ['Machine Learning', 'We need Machine   Learning skills', true],
    ['Machine Learning', 'machine-learning', false],
    ['Node.js', 'node.JS engineer', true],
  ])('matches %s against %s as %s', (term, text, expected) => {
    expect(containsTerm(text, term)).toBe(expected);
  });

  it('escapes regex characters and handles a 50-character special skill quickly', () => {
    const special = '[]{}()*+?.^$|\\'.repeat(6).slice(0, 50);
    expect(special).toHaveLength(50);
    expect(() => buildTermRegExp(special)).not.toThrow();
    expect(containsTerm(`prefix ${special} suffix`, special)).toBe(true);
    expect(containsTerm('C++', 'C++')).toBe(true);

    const longText = 'a'.repeat(6000);
    const started = Date.now();
    expect(containsTerm(longText, special)).toBe(false);
    expect(Date.now() - started).toBeLessThan(100);
  });
});

describe('relevance points', () => {
  it('scores a whole role in the title 6, and not also the role words', () => {
    expect(relevanceScore(prefs(), content({ title: 'Backend Developer' }))).toBe(6);
  });

  it('scores each role word in the title 2 when the whole role is absent, ignoring filler words', () => {
    expect(relevanceScore(prefs(), content({ title: 'Senior Backend Engineer' }))).toBe(2);
    expect(
      relevanceScore(
        prefs({ roles: ['Senior Backend Developer'] }),
        content({ title: 'Senior Developer' }),
      ),
    ).toBe(2);
    expect(IGNORED_ROLE_WORDS.has('senior')).toBe(true);
    expect(IGNORED_ROLE_WORDS.has('junior')).toBe(true);
    expect(IGNORED_ROLE_WORDS.has('and')).toBe(true);
    expect(IGNORED_ROLE_WORDS.has('of')).toBe(true);
    expect(
      relevanceScore(
        prefs({ roles: ['and of senior junior'] }),
        content({ title: 'senior junior and of backend' }),
      ),
    ).toBeNull();
  });

  it('scores skills 3 in job skills, 3 in the title, 1 in the description, else 0', () => {
    const wanted = prefs({ roles: [], skills: ['Node.js'] });
    expect(relevanceScore(wanted, content({ skills: ['Node.js'] }))).toBe(3);
    expect(relevanceScore(wanted, content({ title: 'Node.js Engineer' }))).toBe(3);
    expect(relevanceScore(wanted, content({ description: 'We use Node.js' }))).toBe(1);
    expect(relevanceScore(wanted, content({ description: 'We use Python' }))).toBeNull();
    // A skill in job skills wins over the title and description; it is not added twice.
    expect(
      relevanceScore(
        wanted,
        content({ title: 'Node.js Engineer', skills: ['Node.js'], description: 'Node.js' }),
      ),
    ).toBe(3);
  });

  it('adds 2 for a wanted location and 2 for a wanted job type', () => {
    const wanted = prefs({
      roles: [],
      skills: ['Node.js'],
      locations: ['Remote'],
      jobTypes: ['FULL_TIME'],
    });
    expect(
      relevanceScore(
        wanted,
        content({
          skills: ['Node.js'],
          location: 'Remote - India',
          employmentType: 'Full-time',
        }),
      ),
    ).toBe(7);
    // Location and job type alone never make a job relevant.
    expect(
      relevanceScore(
        prefs({ roles: [], skills: [], locations: ['Remote'], jobTypes: ['FULL_TIME'] }),
        content({ location: 'Remote', employmentType: 'Full-time' }),
      ),
    ).toBeNull();
    // A wanted job type mismatch adds nothing.
    expect(
      relevanceScore(
        prefs({ roles: [], skills: ['Node.js'], jobTypes: ['INTERNSHIP'] }),
        content({ skills: ['Node.js'], employmentType: 'Contract' }),
      ),
    ).toBe(3);
    expect(
      relevanceScore(
        prefs({ roles: [], skills: ['Node.js'], jobTypes: ['INTERNSHIP'] }),
        content({ skills: ['Node.js'], employmentType: 'Intern' }),
      ),
    ).toBe(5);
  });

  it('leaves out a job with neither a role nor a skill point', () => {
    expect(relevanceScore(prefs({ roles: ['Data scientist'] }), content({ title: 'Chef' }))).toBeNull();
  });
});

describe('compiled relevance scorer', () => {
  it('gives the same points as relevanceScore and finds several skills in one description pass', () => {
    const wanted = prefs({
      roles: ['Backend developer'],
      skills: ['Node.js', 'MongoDB', 'Docker', 'Kubernetes', 'C++', 'Machine Learning'],
      locations: ['Remote'],
      jobTypes: ['FULL_TIME'],
    });
    const job = content({
      title: 'Backend Developer',
      description: 'Use Node.js, MongoDB and C++ to run Machine Learning pipelines on Kubernetes.',
      skills: [],
      location: 'Remote',
      employmentType: 'Full-time',
    });
    const scorer = createRelevanceScorer(wanted);

    // Whole role 6, five skills in the description (1 each), location 2, job type 2.
    expect(scorer(job)).toEqual({
      role: 6,
      skill: 5,
      location: 2,
      jobType: 2,
      total: 15,
    });
    expect(scorer(job)?.total).toBe(relevanceScore(wanted, job));
  });
});
