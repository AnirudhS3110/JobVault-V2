import { describe, expect, it } from 'vitest';
import {
  scorePosting,
  tallyScores,
  tallySkillsFound,
  type DraftFields,
  type FieldName,
  type FieldResult,
  type PostingTruth,
} from './extraction-score.js';

const truth: PostingTruth = {
  title: 'Backend Engineer',
  company: 'Acme Software Private Limited',
  location: 'Bengaluru; Remote',
  employmentType: 'Full time',
  experience: '3+ years',
  salary: '₹12,00,000 - 18,00,000 /year',
  internshipDuration: null,
  skills: ['Node.js', 'MongoDB', 'Golang|Go'],
  closingDate: '2027-03-31',
};

const draft: DraftFields = {
  title: 'Backend Engineer',
  company: 'Acme Software Private Limited',
  location: 'Bengaluru; Remote',
  employmentType: 'Full time',
  experience: '3+ years',
  salary: '₹12,00,000 - 18,00,000 /year',
  internshipDuration: null,
  skills: ['Node.js', 'MongoDB', 'Go'],
  closingDate: '2027-03-31',
};

function resultFor(field: FieldName, t: PostingTruth, d: DraftFields): FieldResult {
  const score = scorePosting(t, d).find((entry) => entry.field === field);
  if (!score) {
    throw new Error(`no score for ${field}`);
  }
  return score.result;
}

describe('scorePosting', () => {
  it('scores every field of a draft that matches the truth as right', () => {
    const results = scorePosting(truth, draft).map((score) => score.result);
    expect(results.every((result) => result === 'right')).toBe(true);
    expect(scorePosting(truth, draft)).toHaveLength(9);
  });

  it('calls a filled field that the page does not state invented', () => {
    expect(resultFor('salary', { ...truth, salary: null }, { ...draft, salary: '₹5 LPA' })).toBe('invented');
    expect(resultFor('skills', { ...truth, skills: [] }, { ...draft, skills: ['Excel'] })).toBe('invented');
    expect(resultFor('closingDate', { ...truth, closingDate: null }, draft)).toBe('invented');
  });

  it('calls an empty field that the page states missed', () => {
    expect(resultFor('company', { ...truth, company: 'Acme' }, { ...draft, company: null })).toBe('missed');
    expect(resultFor('skills', truth, { ...draft, skills: [] })).toBe('missed');
    expect(resultFor('closingDate', truth, { ...draft, closingDate: null })).toBe('missed');
  });

  it('calls a field that the page does not state and the draft leaves empty right', () => {
    expect(resultFor('internshipDuration', truth, draft)).toBe('right');
    expect(resultFor('skills', { ...truth, skills: [] }, { ...draft, skills: [] })).toBe('right');
  });

  it('ignores case, spacing and punctuation, but not extra words in a title', () => {
    expect(resultFor('title', { ...truth, title: 'Backend Engineer' }, { ...draft, title: 'backend  engineer' })).toBe('right');
    expect(resultFor('title', { ...truth, title: 'Backend Engineer' }, { ...draft, title: 'Backend Engineer at Acme' })).toBe('wrong');
    expect(resultFor('title', { ...truth, title: 'Risk & Data (m/f/d)' }, { ...draft, title: 'Risk & Data (m/f/d).' })).toBe('right');
  });

  it('accepts any of the alternatives written with a bar', () => {
    const alternatives = { ...truth, title: 'Inside Sales - Internship|Inside Sales' };
    expect(resultFor('title', alternatives, { ...draft, title: 'Inside Sales' })).toBe('right');
    expect(resultFor('title', alternatives, { ...draft, title: 'Inside Sales - Internship' })).toBe('right');
    expect(resultFor('title', alternatives, { ...draft, title: 'Sales' })).toBe('wrong');
  });

  describe('company', () => {
    it('accepts a shorter or longer legal name that starts with the same words', () => {
      expect(resultFor('company', truth, { ...draft, company: 'Acme' })).toBe('right');
      expect(resultFor('company', { ...truth, company: 'Acme' }, { ...draft, company: 'Acme Software Private Limited' })).toBe('right');
    });

    it('does not accept another company that shares a few letters', () => {
      expect(resultFor('company', { ...truth, company: 'Acme' }, { ...draft, company: 'Acmeline' })).toBe('wrong');
      expect(resultFor('company', { ...truth, company: 'Acme' }, { ...draft, company: 'Zenith Acme' })).toBe('wrong');
    });
  });

  describe('employment type, experience, salary and duration', () => {
    it('accept extra words around the stated phrase', () => {
      expect(resultFor('employmentType', truth, { ...draft, employmentType: 'FULL_TIME' })).toBe('right');
      expect(resultFor('employmentType', truth, { ...draft, employmentType: 'Full-time, permanent' })).toBe('right');
      expect(resultFor('experience', truth, { ...draft, experience: '3+ years of experience' })).toBe('right');
    });

    it('reject a phrase that says less than the page', () => {
      expect(resultFor('experience', { ...truth, experience: '3-5 years' }, { ...draft, experience: '3 years' })).toBe('wrong');
      expect(resultFor('salary', truth, { ...draft, salary: '₹12,00,000' })).toBe('wrong');
    });

    it('do not take the end of a range for the whole range', () => {
      expect(resultFor('experience', { ...truth, experience: '5+ years' }, { ...draft, experience: '3-5 years' })).toBe('wrong');
      expect(resultFor('experience', { ...truth, experience: '3-5 years' }, { ...draft, experience: '3 to 5 years' })).toBe('right');
    });

    it('read the same amount written with other separators and period words', () => {
      expect(resultFor('salary', truth, { ...draft, salary: 'INR 1200000-1800000 per year' })).toBe('right');
      expect(resultFor('salary', { ...truth, salary: '₹ 12,000 - 15,000 /month' }, { ...draft, salary: '₹12,000-15,000 per month' })).toBe('right');
      expect(resultFor('experience', { ...truth, experience: '1-3 year' }, { ...draft, experience: '1-3 years' })).toBe('right');
    });

    it('read an amount written short as the same amount written out', () => {
      const short = { ...truth, salary: '$207K - $285K' };
      expect(resultFor('salary', short, { ...draft, salary: 'USD 207000–285000 per year' })).toBe('right');
      expect(resultFor('salary', { ...truth, salary: '₹55L – ₹65L' }, { ...draft, salary: 'INR 5500000-6500000 per year' })).toBe('right');
      expect(resultFor('salary', { ...truth, salary: '8-12 LPA' }, { ...draft, salary: '8 to 12 LPA' })).toBe('right');
      expect(resultFor('salary', { ...truth, salary: '8-12 LPA' }, { ...draft, salary: '₹8,00,000 - 12,00,000' })).toBe('right');
      expect(resultFor('salary', short, { ...draft, salary: 'USD 207000–295000 per year' })).toBe('wrong');
    });

    it('do not take a number inside a longer number', () => {
      expect(resultFor('experience', { ...truth, experience: '5 years' }, { ...draft, experience: '15 years' })).toBe('wrong');
    });
  });

  describe('location', () => {
    it('is right when every stated place appears, even with more places around', () => {
      expect(resultFor('location', truth, { ...draft, location: 'Remote; Bengaluru, Karnataka, India; Pune' })).toBe('right');
    });

    it('is wrong when a stated place is missing', () => {
      expect(resultFor('location', truth, { ...draft, location: 'Bengaluru' })).toBe('wrong');
    });

    it('takes any spelling the truth lists for a place', () => {
      const spelled = { ...truth, location: 'Gurugram|Gurgaon' };
      expect(resultFor('location', spelled, { ...draft, location: 'Gurgaon, Haryana' })).toBe('right');
    });

    it('does not find a place inside another word', () => {
      expect(resultFor('location', { ...truth, location: 'Pune' }, { ...draft, location: 'Punefield' })).toBe('wrong');
    });
  });

  describe('skills', () => {
    it('is wrong, and says how many were found, when a stated skill is missing', () => {
      const score = scorePosting(truth, { ...draft, skills: ['Node.js', 'Docker'] }).find((entry) => entry.field === 'skills');
      expect(score?.result).toBe('wrong');
      expect(score?.found).toBe(1);
      expect(score?.total).toBe(3);
    });

    it('does not penalise extra skills', () => {
      expect(resultFor('skills', truth, { ...draft, skills: ['Node.js', 'MongoDB', 'Golang', 'Kafka', 'Redis'] })).toBe('right');
    });

    it('finds a skill inside a longer name but not a longer name inside a skill', () => {
      expect(resultFor('skills', { ...truth, skills: ['React'] }, { ...draft, skills: ['React.js'] })).toBe('right');
      expect(resultFor('skills', { ...truth, skills: ['Generative AI'] }, { ...draft, skills: ['AI'] })).toBe('wrong');
    });

    it('tells C from C++ and C#', () => {
      expect(resultFor('skills', { ...truth, skills: ['C++'] }, { ...draft, skills: ['C', 'C#'] })).toBe('wrong');
      expect(resultFor('skills', { ...truth, skills: ['C++'] }, { ...draft, skills: ['C++'] })).toBe('right');
    });
  });

  describe('closing date', () => {
    it('must be the same day', () => {
      expect(resultFor('closingDate', truth, { ...draft, closingDate: '2027-03-30' })).toBe('wrong');
      expect(resultFor('closingDate', truth, { ...draft, closingDate: '2027-03-31' })).toBe('right');
    });
  });

  it('gives the expected and the actual value so a wrong value can be listed', () => {
    const score = scorePosting(truth, { ...draft, title: 'Frontend Engineer' }).find((entry) => entry.field === 'title');
    expect(score).toMatchObject({ result: 'wrong', expected: 'Backend Engineer', actual: 'Frontend Engineer' });
  });
});

describe('tallySkillsFound', () => {
  it('adds up the stated skills found across pages and skips pages that state none', () => {
    const partial = scorePosting(truth, { ...draft, skills: ['Node.js'] });
    const noneStated = scorePosting({ ...truth, skills: [] }, { ...draft, skills: ['Excel'] });

    expect(tallySkillsFound([scorePosting(truth, draft), partial, noneStated])).toEqual({ found: 4, total: 6 });
  });
});

describe('tallyScores', () => {
  it('counts each result per field and keeps right-by-nothing-to-find apart', () => {
    const missingCompany = scorePosting(truth, { ...draft, company: null, salary: '₹5 LPA' });
    const tally = tallyScores([scorePosting(truth, draft), missingCompany, scorePosting({ ...truth, salary: null }, draft)]);

    expect(tally.company).toEqual({ right: 2, wrong: 0, missed: 1, invented: 0, emptyOk: 0 });
    expect(tally.salary).toEqual({ right: 1, wrong: 1, missed: 0, invented: 1, emptyOk: 0 });
    expect(tally.internshipDuration).toEqual({ right: 0, wrong: 0, missed: 0, invented: 0, emptyOk: 3 });
  });
});
