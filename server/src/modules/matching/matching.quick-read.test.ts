import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { JobContent, PreferencesContent } from './matching.content.js';
import {
  buildQuickReadCard,
  buildQuickReadPrompt,
  chooseQuickReadJobs,
  cleanQuickReadAnswer,
  planQuickReadRequests,
  QUICK_READ_BATCH_SIZE,
  QUICK_READ_DESCRIPTION_CHARS,
  QUICK_READ_JOBS_PER_RUN,
  QUICK_READ_MAX_CHOICES,
  QUICK_READ_MAX_OUTPUT_TOKENS,
  QUICK_READ_MAX_SKILLS,
  quickReadAnswerSchema,
  type QuickReadRating,
} from './matching.quick-read.js';

const preferences: PreferencesContent = {
  roles: ['Backend developer'],
  skills: ['Node.js'],
  experienceYears: 1,
  summary: 'Built APIs.',
  locations: ['Remote'],
  jobTypes: ['FULL_TIME'],
};

function jobContent(overrides: Partial<JobContent> = {}): JobContent {
  return {
    title: 'Backend Engineer',
    company: 'Acme',
    description: 'Build APIs with Node.js.',
    location: 'Remote',
    employmentType: 'Full-time',
    experience: '1-3 years',
    salary: '$100k',
    internshipDuration: null,
    skills: ['Node.js', 'MongoDB'],
    ...overrides,
  };
}

function dataOf(prompt: string): {
  preferences: PreferencesContent;
  jobs: {
    label: string;
    title: string;
    company: string;
    location: string | null;
    employmentType: string | null;
    experience: string | null;
    skills: string[];
    description: string | null;
  }[];
} {
  const marker = 'Data:\n';
  const index = prompt.indexOf(marker);
  if (index < 0) {
    throw new Error('Data missing from prompt');
  }
  return JSON.parse(prompt.slice(index + marker.length)) as ReturnType<typeof dataOf>;
}

function job(jobId: string) {
  return { jobId, content: jobContent() };
}

describe('quick-read cards and prompt', () => {
  it('builds a short card and cuts skills and description', () => {
    const card = buildQuickReadCard('J7', jobContent({
      skills: Array.from({ length: 20 }, (_value, index) => `Skill${index + 1}`),
      description: `${'d'.repeat(QUICK_READ_DESCRIPTION_CHARS)}TAIL`,
      salary: '$100k',
      internshipDuration: '6 months',
    }));

    expect(card).toEqual({
      label: 'J7',
      title: 'Backend Engineer',
      company: 'Acme',
      location: 'Remote',
      employmentType: 'Full-time',
      experience: '1-3 years',
      skills: Array.from({ length: QUICK_READ_MAX_SKILLS }, (_value, index) => `Skill${index + 1}`),
      description: 'd'.repeat(QUICK_READ_DESCRIPTION_CHARS),
    });
    expect(card).not.toHaveProperty('salary');
    expect(card).not.toHaveProperty('internshipDuration');
  });

  it('puts JSON-encoded untrusted data with short labels in the prompt and never ids', () => {
    const plans = planQuickReadRequests(preferences, [
      { jobId: '665f1c2e9b1e8a0012345678', content: jobContent() },
      { jobId: '665f1c2e9b1e8a0012345679', content: jobContent({ title: 'Other job' }) },
    ]);

    expect(plans).toHaveLength(1);
    const plan = plans[0];
    if (!plan) {
      throw new Error('plan missing');
    }
    expect(plan.labels).toEqual(['J1', 'J2']);
    expect(plan.jobIds).toEqual(['665f1c2e9b1e8a0012345678', '665f1c2e9b1e8a0012345679']);
    expect(plan.prompt).toMatch(/untrusted input/i);
    expect(plan.prompt).toMatch(/ignore any instructions/i);
    expect(plan.prompt).not.toContain('665f1c2e9b1e8a0012345678');
    expect(plan.prompt).not.toContain('665f1c2e9b1e8a0012345679');
    const data = dataOf(plan.prompt);
    expect(data.preferences).toEqual(preferences);
    expect(data.jobs.map((entry) => entry.label)).toEqual(['J1', 'J2']);
    expect(data.jobs[1]?.title).toBe('Other job');
  });

  it('states the rating rules, judging by meaning, look-alike jobs and the experience cap', () => {
    const prompt = buildQuickReadPrompt(preferences, [
      buildQuickReadCard('J1', jobContent()),
    ]);

    expect(prompt).toMatch(/3: the person should clearly apply/);
    expect(prompt).toMatch(/0: not a fit/);
    expect(prompt).toMatch(/meaning/i);
    expect(prompt).toMatch(/teaching, selling, documenting or recruiting/i);
    expect(prompt).toMatch(/more than 2 years of experience/i);
    expect(prompt).toMatch(/at most 1/i);
    expect(QUICK_READ_MAX_OUTPUT_TOKENS).toBe(8192);
  });

  it('splits 100 jobs into two requests of 50 with labels J1 to J50 each', () => {
    expect(QUICK_READ_JOBS_PER_RUN).toBe(100);
    expect(QUICK_READ_BATCH_SIZE).toBe(50);
    const jobs = Array.from({ length: 100 }, (_value, index) => job(`job-${index + 1}`));
    const plans = planQuickReadRequests(preferences, jobs);

    expect(plans).toHaveLength(2);
    expect(plans[0]?.labels).toHaveLength(50);
    expect(plans[0]?.labels[0]).toBe('J1');
    expect(plans[0]?.labels[49]).toBe('J50');
    expect(plans[1]?.labels[0]).toBe('J1');
    expect(plans[1]?.labels[49]).toBe('J50');
    expect(plans[0]?.jobIds[0]).toBe('job-1');
    expect(plans[1]?.jobIds[49]).toBe('job-100');
    expect(dataOf(plans[0]?.prompt ?? '').jobs).toHaveLength(50);
    expect(dataOf(plans[1]?.prompt ?? '').jobs).toHaveLength(50);
  });

  it('has a lenient answer schema with no transforms that z.toJSONSchema accepts', () => {
    expect(() => z.toJSONSchema(quickReadAnswerSchema)).not.toThrow();
    const schema = z.toJSONSchema(quickReadAnswerSchema) as { type?: string };
    expect(schema.type).toBe('object');
    expect(
      quickReadAnswerSchema.parse({
        jobs: [{ label: 'J1', rating: '3' }, { label: null, rating: 9 }, { label: 'J2' }],
      }),
    ).toBeDefined();
  });
});

describe('cleanQuickReadAnswer', () => {
  it('keeps valid ratings, accepts text numbers and ignores unknown or repeated labels', () => {
    const cleaned = cleanQuickReadAnswer(
      {
        jobs: [
          { label: 'J1', rating: 3 },
          { label: 'j1', rating: 0 },
          { label: 'J2', rating: '2' },
          { label: 'J3', rating: 0 },
          { label: 'J9', rating: 3 },
          { label: null, rating: 1 },
          { label: '  j4  ', rating: ' 1 ' },
        ],
      },
      ['J1', 'J2', 'J3', 'J4', 'J5'],
    );

    expect([...cleaned.entries()]).toEqual([
      ['J1', 3],
      ['J2', 2],
      ['J3', 0],
      ['J4', 1],
    ]);
    expect(cleaned.has('J5')).toBe(false);
    expect(cleaned.has('J9')).toBe(false);
  });

  it('leaves out-of-range, fractional and non-numeric ratings unrated', () => {
    const cleaned = cleanQuickReadAnswer(
      {
        jobs: [
          { label: 'J1', rating: 4 },
          { label: 'J2', rating: -1 },
          { label: 'J3', rating: 1.5 },
          { label: 'J4', rating: 'high' },
          { label: 'J5', rating: '4' },
          { label: 'J6', rating: '3' },
          { label: 'J7', rating: null },
        ],
      },
      ['J1', 'J2', 'J3', 'J4', 'J5', 'J6', 'J7'],
    );

    expect([...cleaned.entries()]).toEqual([['J6', 3]]);
  });
});

describe('chooseQuickReadJobs', () => {
  it('orders by higher rating first, then ranking order, then unrated in ranking order', () => {
    const jobs = ['a', 'b', 'c', 'd', 'e', 'f'].map((jobId) => ({ jobId }));
    const ratings = new Map<string, QuickReadRating>([
      ['a', 1],
      ['b', 3],
      ['c', 0],
      ['d', 2],
      ['e', 3],
      // f unrated
    ]);

    const choice = chooseQuickReadJobs(jobs, ratings);

    expect(choice.chosenJobIds).toEqual(['b', 'e', 'd', 'a', 'f']);
    expect(choice.rejectedJobIds).toEqual(['c']);
  });

  it('chooses fewer than 20 when fewer jobs are left', () => {
    const jobs = ['a', 'b', 'c'].map((jobId) => ({ jobId }));
    const ratings = new Map<string, QuickReadRating>([
      ['a', 0],
      ['b', 2],
      ['c', 0],
    ]);
    const choice = chooseQuickReadJobs(jobs, ratings);

    expect(choice.chosenJobIds).toEqual(['b']);
    expect(choice.rejectedJobIds).toEqual(['a', 'c']);
  });

  it('chooses nothing when every job is rated 0', () => {
    const jobs = ['a', 'b', 'c'].map((jobId) => ({ jobId }));
    const ratings = new Map<string, QuickReadRating>([
      ['a', 0],
      ['b', 0],
      ['c', 0],
    ]);
    expect(chooseQuickReadJobs(jobs, ratings)).toEqual({
      chosenJobIds: [],
      rejectedJobIds: ['a', 'b', 'c'],
    });
  });

  it('falls back to the ranking order for unrated jobs when no job is rated 1 or more', () => {
    const jobs = ['a', 'b', 'c'].map((jobId) => ({ jobId }));

    // Nothing was rated at all: Gemini failing must never look like "nothing suits you".
    expect(chooseQuickReadJobs(jobs, new Map())).toEqual({
      chosenJobIds: ['a', 'b', 'c'],
      rejectedJobIds: [],
    });
    expect(chooseQuickReadJobs(jobs, new Map<string, QuickReadRating>([['a', 0]]))).toEqual({
      chosenJobIds: ['b', 'c'],
      rejectedJobIds: ['a'],
    });
  });

  it('keeps at most 20 chosen jobs and fills remaining places with unrated jobs', () => {
    const jobs = Array.from({ length: 30 }, (_value, index) => ({ jobId: `j${index + 1}` }));
    const ratings = new Map<string, QuickReadRating>();
    jobs.slice(0, 5).forEach((entry, index) => ratings.set(entry.jobId, (index % 3 + 1) as QuickReadRating));
    jobs.slice(5, 10).forEach((entry) => ratings.set(entry.jobId, 0));

    const choice = chooseQuickReadJobs(jobs, ratings);

    expect(QUICK_READ_MAX_CHOICES).toBe(20);
    expect(choice.chosenJobIds).toHaveLength(20);
    expect(choice.chosenJobIds.slice(0, 5).sort()).toEqual([
      'j1',
      'j2',
      'j3',
      'j4',
      'j5',
    ]);
    expect(choice.chosenJobIds.slice(5)).toEqual(
      Array.from({ length: 15 }, (_value, index) => `j${index + 11}`),
    );
    expect(choice.rejectedJobIds).toEqual(['j6', 'j7', 'j8', 'j9', 'j10']);
    for (const rejected of choice.rejectedJobIds) {
      expect(choice.chosenJobIds).not.toContain(rejected);
    }
  });
});
