import * as cheerio from 'cheerio';
import { describe, expect, it } from 'vitest';
import { findSiteJobData, type SiteJobData } from './job-data.js';

/** Reads one raw JSON-LD block, exactly as it stands in a page. */
function read(raw: string, headings: readonly string[]): SiteJobData | null {
  return findSiteJobData(cheerio.load(`<script type="application/ld+json">${raw}</script>`), headings);
}
const posting = (fields: Record<string, unknown>): string =>
  JSON.stringify({ '@type': 'JobPosting', title: 'Dev', ...fields });
const closingDate = (validThrough: string): string | null | undefined =>
  read(posting({ validThrough }), [])?.closingDate;
const salary = (value: unknown): string | null | undefined =>
  read(posting({ baseSalary: { currency: 'INR', value } }), [])?.salary;

const twoPostings = JSON.stringify([
  { '@type': 'JobPosting', title: 'Another Job Nearby' },
  { '@type': 'JobPosting', title: 'The Job Of This Page', hiringOrganization: { name: 'Acme' } },
]);

describe('job data that is slightly broken', () => {
  it.each([
    ['a raw line break in a string', '{"@type":"JobPosting","title":"Dev","description":"one\ntwo"}'],
    ['a raw tab in a string', '{"@type":"JobPosting","title":"Dev","description":"one\ttwo"}'],
    ['a trailing comma', '{"@type":"JobPosting","title":"Dev",}'],
    ['a trailing comma in a list', '{"@type":"JobPosting","title":"Dev","skills":["Go", ] }'],
    ['the type as a URL', '{"@type":"http://schema.org/JobPosting","title":"Dev"}'],
    ['the type as a secure URL', '{"@type":"https://schema.org/JobPosting","title":"Dev"}'],
    ['mainEntity', '{"@type":"WebPage","mainEntity":{"@type":"JobPosting","title":"Dev"}}'],
  ])('reads job data with %s', (_name, raw) => {
    expect(read(raw, [])?.title).toBe('Dev');
  });

  it('repairs without changing the text of a value', () => {
    const data = read('{"@type":"JobPosting","title":"Say \\"hi, }\\" and [a, ]","description":"one\ntwo",}', []);

    expect(data?.title).toBe('Say "hi, }" and [a, ]');
    expect(data?.description).toBe('one\ntwo');
  });

  it('gives nothing for text that is not JSON, and still reads the block next to it', () => {
    expect(read('{ not json', [])).toBeNull();
    const $ = cheerio.load(
      `<script type="application/ld+json">{ not json }</script><script type="application/ld+json">${posting({})}</script>`,
    );
    expect(findSiteJobData($, [])?.title).toBe('Dev');
  });

  it('decodes HTML codes', () => {
    expect(read('{"@type":"JobPosting","title":"Risk &amp; Data"}', [])?.title).toBe('Risk & Data');
    expect(read(posting({ hiringOrganization: { name: 'Fish &#38; Co' }, skills: 'R&amp;D' }), [])).toMatchObject({
      company: 'Fish & Co',
      skills: ['R&D'],
    });
  });

  it('reads an escaped line break in a description as a line break', () => {
    expect(read(posting({ description: '<p>One</p>\\n<p>Two</p>' }), [])?.description).toBe('One\n\nTwo');
  });

  it('is null for data about something else', () => {
    expect(read('{"@type":"Organization","name":"Acme"}', [])).toBeNull();
    expect(read('null', [])).toBeNull();
  });
});

describe('several postings on one page', () => {
  it('takes the posting the page is about', () => {
    expect(read(twoPostings, ['The Job Of This Page'])).toMatchObject({ title: 'The Job Of This Page', company: 'Acme' });
  });

  it('finds it inside a longer page title, ignoring case and spacing', () => {
    expect(read(twoPostings, ['the job  of this page | Acme careers'])?.title).toBe('The Job Of This Page');
  });

  it('ignores several postings when none matches', () => {
    expect(read(twoPostings, ['Careers'])).toBeNull();
    expect(read(twoPostings, [])).toBeNull();
  });

  it('prefers the first heading, so the headings of similar jobs further down do not win', () => {
    expect(read(twoPostings, ['The Job Of This Page', 'Another Job Nearby'])?.title).toBe('The Job Of This Page');
  });

  it('prefers the longest title that fits: "Engineer" is not "Senior Engineer"', () => {
    const similar = JSON.stringify([
      { '@type': 'JobPosting', title: 'Engineer' },
      { '@type': 'JobPosting', title: 'Senior Engineer' },
    ]);

    expect(read(similar, ['Senior Engineer at Acme'])?.title).toBe('Senior Engineer');
    expect(read(similar, ['Engineering at Acme'])).toBeNull();
  });

  it('does not take a similar job whose title is only part of the title of this page', () => {
    const similar = JSON.stringify([
      { '@type': 'JobPosting', title: 'Software Engineer' },
      { '@type': 'JobPosting', title: 'Data Analyst' },
    ]);

    expect(read(similar, ['Senior Software Engineer | Acme', 'Senior Software Engineer'])).toBeNull();
  });

  it.each([
    'The Job Of This Page at Acme',
    'Acme - The Job Of This Page',
    'Job Application for The Job Of This Page at Acme',
    'Acme is hiring The Job Of This Page job in Pune',
    'The Job Of This Page (Remote)',
  ])('recognises it in the page title "%s"', (title) => {
    expect(read(twoPostings, [title])?.title).toBe('The Job Of This Page');
  });
});

describe('closing dates', () => {
  it.each([
    ['2027-03-31', '2027-03-31'],
    ['2027-03-31T00:00:00+05:30', '2027-03-31'],
    ['2027-03-31T23:59:59Z', '2027-03-31'],
    ['2027-03-31 00:00:00', '2027-03-31'],
    ['2027/3/31', '2027-03-31'],
    ['31/03/2027', '2027-03-31'],
    ['03/31/2027', '2027-03-31'],
    ['31.03.2027', '2027-03-31'],
    ['05/05/2027', '2027-05-05'],
    ['31 March 2027', '2027-03-31'],
    ['Mar 31, 2027', '2027-03-31'],
    ['Wed, 31 Mar 2027 00:00:00 GMT', '2027-03-31'],
    ['05/01/2027', null],
    ['2027-02-31', null],
    ['31/13/2027', null],
    ['March 2027', null],
    ['soon', null],
    ['', null],
  ])('reads the closing date %s as %s', (raw, expected) => {
    expect(closingDate(raw)).toBe(expected);
  });
});

describe('salary', () => {
  it('has no salary when every amount is 0', () => {
    expect(salary({ minValue: 0, maxValue: 0 })).toBeNull();
    expect(salary({ value: '0' })).toBeNull();
    expect(salary(0)).toBeNull();
  });

  it('keeps an amount next to a 0', () => {
    expect(salary({ minValue: 0, maxValue: 500000, unitText: 'YEAR' })).toBe('INR 0–500000 per year');
  });

  it('writes equal ends of a range as one amount', () => {
    expect(salary({ minValue: 100000, maxValue: 100000, unitText: 'YEAR' })).toBe('INR 100000 per year');
  });
});

describe('placeholder values', () => {
  const placeholders = ['-', '--', 'NA', 'N/A', 'null', 'None', 'not specified', 'Not disclosed.', 'not mentioned', 'Not available.'];

  it.each(placeholders)('treats %j as nothing in every field', (placeholder) => {
    const data = read(
      posting({
        title: placeholder,
        hiringOrganization: { name: placeholder },
        description: placeholder,
        employmentType: placeholder,
        experienceRequirements: placeholder,
        skills: [placeholder, 'Go'],
        validThrough: placeholder,
        jobLocation: { address: { addressLocality: placeholder, addressRegion: placeholder, addressCountry: placeholder } },
      }),
      [],
    );

    expect(data).toMatchObject({
      title: null,
      company: null,
      description: null,
      location: null,
      employmentType: null,
      experience: null,
      skills: ['Go'],
      closingDate: null,
    });
  });

  it('has no skills when every skill is a placeholder', () => {
    expect(read(posting({ skills: ['-', 'N/A.', 'none'] }), [])?.skills).toEqual([]);
  });
});

describe('addresses', () => {
  const location = (address: unknown): string | null | undefined =>
    read(posting({ jobLocation: { address } }), [])?.location;

  it.each([
    [
      { addressLocality: ['Ahmedabad'], addressRegion: ['Ahmedabad'], addressCountry: '-' },
      'Ahmedabad',
    ],
    [
      { addressLocality: 'India', addressRegion: 'India', addressCountry: 'IN' },
      'India, IN',
    ],
    [
      { addressLocality: 'Bengaluru / Bangalore, Karnataka, India', addressRegion: 'Karnataka', addressCountry: 'IN' },
      'Bengaluru / Bangalore, Karnataka, India, IN',
    ],
  ])('reads address %j as %j', (address, expected) => {
    expect(location(address)).toBe(expected);
  });

  it('joins the good values of a list part', () => {
    expect(location({ addressLocality: ['Ahmedabad', 'Gandhinagar'], addressRegion: ['-'] })).toBe(
      'Ahmedabad, Gandhinagar',
    );
  });
});

describe('experience', () => {
  const experience = (value: unknown): string | null | undefined =>
    read(posting({ experienceRequirements: value }), [])?.experience;

  it.each(['no requirements', 'None', 'none.', 'N/A', 'n/a.', 'Not specified', 'not specified.', '  None. '])(
    'treats %j as nothing',
    (raw) => {
      expect(experience(raw)).toBeNull();
    },
  );

  it('keeps a stated experience phrase', () => {
    expect(experience('2 years of experience')).toBe('2 years of experience');
  });
});
