import { describe, expect, it } from 'vitest';
import { deriveJobFacets, type JobFacetSource } from './job-facets.js';

const empty = {
  workModes: [],
  cities: [],
  experienceMin: null,
  experienceMax: null,
  jobTypes: [],
  salaryMin: null,
  salaryMax: null,
  stipendMin: null,
  stipendMax: null,
  durationMin: null,
  durationMax: null,
  skillKeys: [],
};

function facets(overrides: Partial<JobFacetSource> = {}) {
  return deriveJobFacets({
    title: 'Backend Engineer',
    location: null,
    employmentType: null,
    experience: null,
    salary: null,
    internshipDuration: null,
    skills: [],
    ...overrides,
  });
}

describe('deriveJobFacets', () => {
  it('returns empty facets for a job with nothing stated', () => {
    expect(facets()).toEqual(empty);
    expect(deriveJobFacets({})).toEqual(empty);
  });

  describe('work modes', () => {
    it.each([
      ['Remote', 'REMOTE'],
      ['Work from home', 'REMOTE'],
      ['WFH', 'REMOTE'],
      ['Anywhere', 'REMOTE'],
      ['Hybrid', 'HYBRID'],
      ['On-site', 'ONSITE'],
      ['Onsite', 'ONSITE'],
      ['In office', 'ONSITE'],
      ['Work from office', 'ONSITE'],
    ])('reads %s from location as %s', (location, mode) => {
      expect(facets({ location }).workModes).toEqual([mode]);
      expect(facets({ employmentType: location }).workModes).toEqual([mode]);
    });

    it('reads Remote (India) as remote and India as a city', () => {
      expect(facets({ location: 'Remote (India)' })).toMatchObject({
        workModes: ['REMOTE'],
        cities: ['India'],
      });
    });

    it('gives no work mode for a city alone', () => {
      expect(facets({ location: 'Bengaluru, Karnataka, India' }).workModes).toEqual([]);
    });

    it('keeps several modes in a stable order', () => {
      expect(facets({ location: 'Hybrid; On-site', employmentType: 'Remote' }).workModes).toEqual([
        'REMOTE',
        'HYBRID',
        'ONSITE',
      ]);
    });
  });

  describe('cities', () => {
    it.each([
      ['Bengaluru; Mumbai', ['Bengaluru', 'Mumbai']],
      ['Bangalore, Karnataka, India', ['Bengaluru']],
      ['Pune, Mumbai', ['Pune', 'Mumbai']],
      ['Austin, TX', ['Austin']],
      ['Remote (India)', ['India']],
      ['Remote', []],
      ['Pune, Maharashtra, India', ['Pune']],
      ['Bengaluru; Bengaluru', ['Bengaluru']],
    ])('reads %j as %j', (location, cities) => {
      expect(facets({ location }).cities).toEqual(cities);
    });

    it.each([
      ['bangalore', 'Bengaluru'],
      ['BENGALOORU', 'Bengaluru'],
      ['Gurgaon', 'Gurugram'],
      ['Bombay', 'Mumbai'],
      ['Madras', 'Chennai'],
      ['Calcutta', 'Kolkata'],
      ['New Delhi', 'Delhi'],
      ['Cochin', 'Kochi'],
      ['Trivandrum', 'Thiruvananthapuram'],
    ])('maps the alias %j to %j', (location, city) => {
      expect(facets({ location }).cities).toEqual([city]);
    });
  });

  describe('experience', () => {
    it.each([
      ['0-2 years', 0, 2],
      ['4 - 8 yrs', 4, 8],
      ['3–7 years', 3, 7],
      ['3+ years', 3, null],
      ['5 years', 5, null],
      ['up to 2 years', 0, 2],
      ['Fresher', 0, 1],
      ['Entry level', 0, 1],
      ['6 months', 0.5, null],
      ['2 years to 4 years', 2, 4],
    ])('reads %j as %s to %s', (experience, min, max) => {
      expect(facets({ experience })).toMatchObject({ experienceMin: min, experienceMax: max });
    });

    it.each(['0-2 years; 3+ years', '3 years and 5 years', 'Not stated', 'Freshers with 2+ years'])(
      'returns null for the unclear experience %j',
      (experience) => {
        expect(facets({ experience })).toMatchObject({ experienceMin: null, experienceMax: null });
      },
    );
  });

  describe('job types and internship', () => {
    it.each([
      ['Full time', 'FULL_TIME'],
      ['FULL_TIME', 'FULL_TIME'],
      ['Permanent', 'FULL_TIME'],
      ['Vollzeit', 'FULL_TIME'],
      ['Internship', 'INTERNSHIP'],
      ['Intern', 'INTERNSHIP'],
      ['Contract', 'CONTRACT'],
      ['Freelance', 'CONTRACT'],
      ['Temporary', 'CONTRACT'],
      ['Part-time', 'PART_TIME'],
    ])('reads employment type %j as %s', (employmentType, type) => {
      expect(facets({ employmentType }).jobTypes).toEqual([type]);
    });

    it('keeps several types', () => {
      expect(facets({ employmentType: 'Full-time, Contract' }).jobTypes).toEqual([
        'FULL_TIME',
        'CONTRACT',
      ]);
    });

    it('does not treat International as an internship', () => {
      expect(facets({ title: 'International Sales Manager', employmentType: 'Full-time' })).toMatchObject({
        jobTypes: ['FULL_TIME'],
      });
      expect(facets({ title: 'International Sales Manager', employmentType: 'International' }).jobTypes).toEqual([]);
    });

    it('treats the word intern or internship in the title as an internship', () => {
      expect(facets({ title: 'Software Engineer Intern' }).jobTypes).toEqual(['INTERNSHIP']);
      expect(facets({ title: 'Summer Internship 2027', employmentType: 'Full-time' }).jobTypes).toEqual([
        'FULL_TIME',
        'INTERNSHIP',
      ]);
    });

    it('treats an internship duration as an internship', () => {
      expect(facets({ internshipDuration: '6 months' }).jobTypes).toEqual(['INTERNSHIP']);
    });
  });

  describe('pay', () => {
    it.each([
      ['₹3L - ₹7L / yr', 300000, 700000],
      ['8-12 LPA', 800000, 1200000],
      ['₹ 2,40,000 - 3,00,000 /year', 240000, 300000],
      ['₹45,000/month', 540000, 540000],
      ['10-20 Lacs PA', 1000000, 2000000],
      ['₹55L – ₹65L', 5500000, 6500000],
      ['1.2 Cr', 12000000, 12000000],
      ['₹15k/month', 180000, 180000],
      ['5 LPA', 500000, 500000],
      ['8-12 lakhs', 800000, 1200000],
    ])('reads salary %j as annual %s to %s', (salary, min, max) => {
      expect(facets({ salary })).toMatchObject({
        salaryMin: min,
        salaryMax: max,
        stipendMin: null,
        stipendMax: null,
      });
    });

    it('puts an internship pay into the stipend', () => {
      expect(facets({ title: 'Design Intern', salary: '₹45,000/month' })).toMatchObject({
        salaryMin: null,
        salaryMax: null,
        stipendMin: 45000,
        stipendMax: 45000,
      });
      expect(facets({ employmentType: 'Internship', salary: '₹15k/month' })).toMatchObject({
        salaryMin: null,
        salaryMax: null,
        stipendMin: 15000,
        stipendMax: 15000,
      });
    });

    it('reads Unpaid as a zero stipend', () => {
      expect(facets({ title: 'Marketing Intern', salary: 'Unpaid' })).toMatchObject({
        salaryMin: null,
        salaryMax: null,
        stipendMin: 0,
        stipendMax: 0,
      });
    });

    it.each([
      '$165K',
      '£38,784',
      'Not disclosed',
      'Competitive',
      '₹45,000',
      '₹500/hour',
      '₹2000/day',
      '₹5000/week',
      'USD 100000',
      'INR 50000 per month per hour',
      '',
      null,
    ])('returns no pay for %j', (salary) => {
      expect(facets({ salary })).toMatchObject({
        salaryMin: null,
        salaryMax: null,
        stipendMin: null,
        stipendMax: null,
      });
    });
  });

  describe('duration', () => {
    it.each([
      ['6 months', 6, 6],
      ['3–6 months', 3, 6],
      ['2 months to 6 months', 2, 6],
      ['12 weeks', 3, 3],
      ['1 year', 12, 12],
      ['2 years', 24, 24],
    ])('reads %j as %s to %s months', (duration, min, max) => {
      expect(facets({ internshipDuration: duration })).toMatchObject({
        durationMin: min,
        durationMax: max,
      });
    });

    it.each(['flexible', '3 months or 6 months', '', null])('returns no duration for %j', (duration) => {
      expect(facets({ internshipDuration: duration })).toMatchObject({
        durationMin: null,
        durationMax: null,
      });
    });
  });

  describe('skills', () => {
    it('stores lower-case skill keys once', () => {
      expect(facets({ skills: ['React', 'Node.js', 'react', 'C++'] }).skillKeys).toEqual([
        'react',
        'node.js',
        'c++',
      ]);
    });
  });
});

describe('deriveJobFacets: wording found on real job pages', () => {
  it.each([
    ['5-7+ years', 5, null],
    ['8-10+ years', 8, null],
    ['up to ~2 years', 0, 2],
    ['6 months - 2 years', 0.5, 2],
    ['Freshers / 0-2 years', 0, 2],
    ['Entry level, 3+ years', null, null],
    ['0 years', 0, 1],
    ['0+ years', 0, null],
  ])('reads the experience "%s"', (experience, min, max) => {
    expect(facets({ experience })).toMatchObject({ experienceMin: min, experienceMax: max });
  });

  it.each([
    ['Hybrid Pune', ['Pune']],
    ['Remote India', ['India']],
    ['In-office, Pune', ['Pune']],
    ['Pune; Goa', ['Pune', 'Goa']],
    ['Singapore; Bengaluru', ['Singapore', 'Bengaluru']],
    ['Anywhere in the World', []],
    ['constructor', ['constructor']],
    ['__proto__', ['__proto__']],
  ])('reads the places in "%s"', (location, cities) => {
    expect(facets({ location }).cities).toEqual(cities);
  });

  it.each([
    ['12-week', 3],
    ['12+ weeks', 3],
    ['10 weeks', 3],
    ['2 weeks', 1],
  ])('reads the duration "%s" as whole months', (internshipDuration, months) => {
    expect(facets({ internshipDuration })).toMatchObject({ durationMin: months, durationMax: months });
  });

  it('does not lend the unit of one amount to a full amount beside it', () => {
    expect(facets({ salary: '₹8 LPA + ₹10,000 bonus' })).toMatchObject({ salaryMin: null, salaryMax: null });
    expect(facets({ salary: '8-12 LPA' })).toMatchObject({ salaryMin: 800_000, salaryMax: 1_200_000 });
  });
});
