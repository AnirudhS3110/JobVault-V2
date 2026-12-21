import { describe, expect, it } from 'vitest';
import {
  jobContentHash,
  preferencesContentHash,
  type JobContent,
  type PreferencesContent,
} from './matching.content.js';
import {
  buildTermRegExp,
  containsTerm,
  IGNORED_ROLE_WORDS,
  mentionTerms,
  relevanceScore,
  shortlistJobs,
  type ShortlistCandidate,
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

function candidate(
  jobId: string,
  overrides: Partial<JobContent> = {},
  createdAt = new Date('2026-12-21T10:00:00Z'),
): ShortlistCandidate {
  return { jobId, createdAt, content: content(overrides) };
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

describe('shortlist', () => {
  it('orders best relevance first and newest first on ties, limiting to 20', () => {
    const jobs = Array.from({ length: 25 }, (_value, index) =>
      candidate(
        `job-${String(index).padStart(2, '0')}`,
        { title: 'Backend Developer', skills: ['Node.js'] },
        new Date(Date.UTC(2026, 11, 1, 0, index)),
      ),
    );
    jobs[0] = candidate(
      'job-best',
      { title: 'Backend Developer', skills: ['Node.js', 'MongoDB'] },
      new Date(Date.UTC(2020, 0, 1)),
    );

    const picked = shortlistJobs(
      prefs({ skills: ['Node.js', 'MongoDB'] }),
      jobs,
      [],
      20,
    );

    expect(picked).toHaveLength(20);
    expect(picked[0]?.jobId).toBe('job-best');
    // Among the tied remaining candidates, newest first.
    const tied = picked.slice(1);
    for (let i = 1; i < tied.length; i += 1) {
      const prev = tied[i - 1]?.createdAt.getTime() ?? 0;
      const current = tied[i]?.createdAt.getTime() ?? 0;
      expect(prev).toBeGreaterThanOrEqual(current);
    }
  });

  it('skips jobs that already have a current match for the same preferences and content', () => {
    const preferences = prefs({ skills: ['Node.js'] });
    const job = candidate('job-1', { skills: ['Node.js'] });
    const currentMatch = {
      jobId: 'job-1',
      preferencesHash: preferencesContentHash(preferences),
      contentHash: jobContentHash(job.content),
    };

    expect(shortlistJobs(preferences, [job], [currentMatch])).toEqual([]);

    // Same preferences, changed job content: scored again.
    const changedJob = candidate('job-1', { skills: ['Node.js'], title: 'Backend Developer' });
    expect(shortlistJobs(preferences, [changedJob], [currentMatch])).toHaveLength(1);

    // Changed preferences, same job content: scored again.
    const changedPreferences = prefs({ skills: ['Node.js', 'MongoDB'] });
    expect(shortlistJobs(changedPreferences, [job], [currentMatch])).toHaveLength(1);
  });

  it('a second run goes on to the next jobs', () => {
    const preferences = prefs({ skills: ['Node.js'] });
    const jobs = Array.from({ length: 25 }, (_value, index) =>
      candidate(
        `job-${index}`,
        { title: 'Backend Developer', skills: ['Node.js'] },
        new Date(Date.UTC(2026, 11, 1, 0, index)),
      ),
    );
    const first = shortlistJobs(preferences, jobs);
    expect(first).toHaveLength(20);

    const currentMatches = first.map((entry) => ({
      jobId: entry.jobId,
      preferencesHash: preferencesContentHash(preferences),
      contentHash: entry.contentHash,
    }));
    const second = shortlistJobs(preferences, jobs, currentMatches);

    expect(second).toHaveLength(5);
    expect(second.map((entry) => entry.jobId).sort()).toEqual(
      jobs.slice(0, 5).map((job) => job.jobId).sort(),
    );
  });

  it('mention terms are wanted skills plus non-ignored role words', () => {
    const terms = mentionTerms(
      prefs({ roles: ['Senior Backend Developer'], skills: ['Node.js', 'node.js', 'C++'] }),
    );
    expect(terms).toEqual(['Node.js', 'C++', 'backend', 'developer']);
    expect(mentionTerms(prefs({ roles: ['and of senior'], skills: [] }))).toEqual([]);
  });
});
