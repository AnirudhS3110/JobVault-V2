import { describe, expect, it, vi } from 'vitest';
import { extractedJobDataSchema } from './extraction.data.js';
import type { PageExtraction } from './extractors.js';
import type { GeminiExtractor, JobReading, JobReadResult } from './gemini.client.js';
import type { SiteJobData } from './job-data.js';
import { buildDraft, readJobPage, readPageContent } from './read-job-page.js';

const NO_JOB_DATA: SiteJobData = {
  title: null,
  company: null,
  description: null,
  location: null,
  employmentType: null,
  experience: null,
  salary: null,
  internshipDuration: null,
  skills: [],
  closingDate: null,
};
const NO_FIELDS: JobReading['fields'] = {
  title: null,
  company: null,
  location: null,
  employmentType: null,
  department: null,
  experience: null,
  salary: null,
  internshipDuration: null,
  skills: [],
  closingDate: null,
  applicationUrl: null,
  contactEmails: [],
  contactPhones: [],
};

type Changes = Partial<Omit<JobReading, 'fields'>> & { fields?: Partial<JobReading['fields']> };
const reading = ({ fields, ...changes }: Changes = {}): JobReading => ({
  pageKind: 'ONE_JOB',
  fields: { ...NO_FIELDS, ...fields },
  description: null,
  model: 'the-model',
  dropped: [],
  ...changes,
});

const TEXT = 'Home\nBackend Engineer\nWe build tools\nfor schools. You know Go.\nApply by email.\nSimilar jobs\nDesigner';
const page = (changes: Partial<PageExtraction> = {}): PageExtraction => ({
  jobData: null,
  content: TEXT,
  visibleText: TEXT,
  visibleTextFirstLine: 1,
  ...changes,
});

describe('buildDraft', () => {
  it('keeps every value of the site and lets Gemini fill the rest', () => {
    const jobData: SiteJobData = {
      ...NO_JOB_DATA,
      title: 'Backend Engineer',
      company: 'Acme',
      skills: ['Go'],
      description: 'From the site.',
    };
    const draft = buildDraft(
      page({ jobData }),
      reading({
        fields: { title: 'Other', company: 'Other', location: 'Pune', skills: ['SQL'], closingDate: '2027-03-31' },
        description: { firstLine: 3, lastLine: 5 },
      }),
    );

    expect(draft).toEqual({
      ...NO_JOB_DATA,
      title: 'Backend Engineer',
      company: 'Acme',
      skills: ['Go'],
      description: 'From the site.',
      location: 'Pune',
      closingDate: '2027-03-31',
      department: null,
      applicationUrl: null,
      contactEmails: [],
      contactPhones: [],
      usedAi: true,
      aiModel: 'the-model',
    });
    expect(extractedJobDataSchema.safeParse(draft).success).toBe(true);
  });

  it.each<[string, Changes]>([
    ['skills', { fields: { skills: ['Go'] } }],
    ['a closing date', { fields: { closingDate: '2027-03-31' } }],
    ['contact emails', { fields: { contactEmails: ['hr@acme.example'] } }],
    ['contact phones', { fields: { contactPhones: ['+91 98765 43210'] } }],
    ['the description lines', { description: { firstLine: 3, lastLine: 5 } }],
  ])('says that Gemini helped when it gave only %s', (_name, changes) => {
    expect(buildDraft(page(), reading(changes))).toMatchObject({ usedAi: true, aiModel: 'the-model' });
  });

  it('copies the contact lists when non-empty and leaves them empty without Gemini or site data', () => {
    const withContacts = buildDraft(
      page(),
      reading({ fields: { contactEmails: ['hr@acme.example'], contactPhones: ['+91 98765 43210'] } }),
    );
    expect(withContacts).toMatchObject({
      contactEmails: ['hr@acme.example'],
      contactPhones: ['+91 98765 43210'],
      usedAi: true,
    });
    expect(buildDraft(page({ visibleText: 'hr@acme.example +91 98765 43210' }), null)).toMatchObject({
      contactEmails: [],
      contactPhones: [],
      usedAi: false,
    });
  });

  it('does not say that Gemini helped when it added nothing', () => {
    const jobData = { ...NO_JOB_DATA, title: 'Backend Engineer', description: 'From the site.' };
    const unused = reading({ fields: { title: 'Other' }, description: { firstLine: 3, lastLine: 5 } });

    expect(buildDraft(page({ jobData }), unused)).toMatchObject({ usedAi: false, aiModel: null });
    expect(buildDraft(page({ jobData }), null)).toMatchObject({ usedAi: false, aiModel: null });
    expect(buildDraft(page(), reading())).toMatchObject({ usedAi: false, aiModel: null });
  });

  it('uses the department Gemini chose and leaves a plain job without Gemini null', () => {
    expect(
      buildDraft(page({ jobData: { ...NO_JOB_DATA, title: 'Backend Engineer' } }), reading({ fields: { department: 'DATA_AI' } })),
    ).toMatchObject({ department: 'DATA_AI', usedAi: true });
    expect(buildDraft(page({ jobData: { ...NO_JOB_DATA, title: 'Backend Engineer' } }), null).department).toBeNull();
  });

  const describedBy = (
    firstLine: number,
    lastLine: number,
    visibleText = TEXT,
    changes: Partial<PageExtraction> = {},
  ): string | null =>
    buildDraft(
      page({ content: visibleText, visibleText, visibleTextFirstLine: 1, ...changes }),
      reading({ description: { firstLine, lastLine } }),
    ).description;

  it('copies the description from the page by its line numbers', () => {
    expect(describedBy(3, 5)).toBe('We build tools\nfor schools. You know Go.\nApply by email.');
    expect(describedBy(4, 4)).toBe('for schools. You know Go.');
  });

  it('never copies lines before the visible text', () => {
    const content = `Page title: Acme\n\n${TEXT}`;

    expect(describedBy(1, 4, TEXT, { content, visibleTextFirstLine: 3 })).toBe('Home\nBackend Engineer');
  });

  it('uses the whole visible text when the copied lines are too short on a long page', () => {
    const line = 'We build reliable tools for teams. '.repeat(10).trim();
    const longText = ['Intro.', line, line, line, line].join('\n');

    expect(longText.length).toBeGreaterThan(1000);
    expect(describedBy(1, 1, longText)).toBe(longText);
  });

  it('uses the whole visible text when there is no description', () => {
    expect(buildDraft(page(), reading()).description).toBe(TEXT);
    expect(buildDraft(page(), null).description).toBe(TEXT);
  });

  it('has no description when the page shows no text', () => {
    expect(
      buildDraft(page({ content: '', visibleText: '' }), reading({ description: { firstLine: 1, lastLine: 1 } })).description,
    ).toBeNull();
  });

  describe('experience and salary from the page', () => {
    it('uses the page words for experience and salary over the site numbers', () => {
      const jobData: SiteJobData = {
        ...NO_JOB_DATA,
        title: 'Engineer',
        experience: '1 months',
        salary: 'INR 420000 per year',
      };
      const draft = buildDraft(
        page({ jobData }),
        reading({ fields: { experience: '0 - 5 years', salary: '₹ 3 LPA - 4.2 LPA' } }),
      );

      expect(draft).toMatchObject({ experience: '0 - 5 years', salary: '₹ 3 LPA - 4.2 LPA', usedAi: true });
    });

    it('keeps the site experience and salary when Gemini does not give them', () => {
      const jobData: SiteJobData = { ...NO_JOB_DATA, title: 'Engineer', experience: '1 months', salary: 'INR 420000 per year' };

      expect(buildDraft(page({ jobData }), reading())).toMatchObject({
        experience: '1 months',
        salary: 'INR 420000 per year',
      });
    });

    it('still keeps experience and salary that only the job data has', () => {
      const jobData: SiteJobData = { ...NO_JOB_DATA, title: 'Engineer', experience: '8 years', salary: 'INR 420000 per year' };

      expect(buildDraft(page({ jobData }), null)).toMatchObject({
        experience: '8 years',
        salary: 'INR 420000 per year',
      });
    });
  });

  describe('codes before a company name', () => {
    const companyDraft = (siteCompany: string, geminiCompany: string | null): string | null =>
      buildDraft(
        page({ jobData: { ...NO_JOB_DATA, title: 'Engineer', company: siteCompany } }),
        reading({ fields: { company: geminiCompany } }),
      ).company;

    it.each([
      ['ADUS-Adobe Inc.', 'Adobe', 'Adobe Inc.'],
      ['100 Salesforce, Inc.', 'Salesforce', 'Salesforce, Inc.'],
      ['ADUS-Adobe Inc.', 'adobe inc.', 'Adobe Inc.'],
    ])('removes the code from %j when Gemini says %j', (site, gemini, expected) => {
      expect(companyDraft(site, gemini)).toBe(expected);
    });

    it.each([
      ['100 Thieves', '100 Thieves'],
      ['HCL-Technologies', 'HCL Technologies'],
      ['ADUS-Adobe Inc.', 'Adob'],
      ['ADUS-Adobe Inc.', 'Adobe Systems'],
      ['ADUS-Adobe Inc.', 'Systems'],
      ['1-Acme', 'Acme'],
      ['ABCDEF-Acme', 'Acme'],
      ['ACME-', 'Acme'],
    ])('leaves %j unchanged when Gemini says %j', (site, gemini) => {
      expect(companyDraft(site, gemini)).toBe(site);
    });

    it('leaves the company unchanged without a Gemini company', () => {
      expect(companyDraft('ADUS-Adobe Inc.', null)).toBe('ADUS-Adobe Inc.');
    });

    it.each([
      ['ADUS-Adobe Inc.', 'Changing the world is what Adobe does.', 'Adobe Inc.'],
      ['100 Salesforce, Inc.', 'Salesforce is the #1 CRM.', 'Salesforce, Inc.'],
      ['HCL-Technologies', 'HCL builds technologies for banks.', 'HCL-Technologies'],
      ['100 Thieves', 'Join 100 Thieves. Thieves wanted.', '100 Thieves'],
      ['ADUS-Adobe Inc.', 'A great place to work.', 'ADUS-Adobe Inc.'],
    ])('for %j on a page that says %j, when Gemini copied the site: %j', (site, visibleText, expected) => {
      const jobData = { ...NO_JOB_DATA, title: 'Backend Engineer', company: site };
      const draft = buildDraft(page({ jobData, visibleText }), reading({ fields: { company: site } }));

      expect(draft.company).toBe(expected);
    });
  });

  describe('place modes from Gemini', () => {
    const locationDraft = (siteLocation: string, geminiLocation: string): string | null =>
      buildDraft(
        page({ jobData: { ...NO_JOB_DATA, title: 'Backend Engineer', location: siteLocation } }),
        reading({ fields: { location: geminiLocation } }),
      ).location;

    it.each([
      ['Porto, PT', 'Porto; Hybrid', 'Porto, PT; Hybrid'],
      ['Paris; Remote', 'Remote', 'Paris; Remote'],
      ['Pune', 'Mumbai', 'Pune'],
      ['Remote, PT', 'Remote', 'Remote, PT'],
      ['Pune', 'hybrid; REMOTE; On-site; Onsite', 'Pune; hybrid; REMOTE; On-site; Onsite'],
    ])('keeps the site place %s and adds only place modes from %s', (site, gemini, expected) => {
      expect(locationDraft(site, gemini)).toBe(expected);
    });

    it('only adds a place mode when the whole place stays within 200 characters', () => {
      const fits = 'a'.repeat(192);
      const tooLong = 'a'.repeat(193);

      expect(locationDraft(fits, 'Remote')).toBe(`${fits}; Remote`);
      expect(locationDraft(tooLong, 'Remote')).toBe(tooLong);
    });

    it('says that Gemini helped when it added a place mode', () => {
      const draft = buildDraft(
        page({ jobData: { ...NO_JOB_DATA, title: 'Backend Engineer', location: 'Porto, PT' } }),
        reading({ fields: { location: 'Hybrid' } }),
      );

      expect(draft).toMatchObject({ location: 'Porto, PT; Hybrid', usedAi: true, aiModel: 'the-model' });
    });
  });
});

describe('readJobPage', () => {
  const LONG = 'We build reliable payment systems and need someone who enjoys owning services. '.repeat(30);
  const html = (body: string, head = '<title>Backend Engineer at Acme</title>'): string =>
    `<html><head>${head}</head><body>${body}</body></html>`;
  const jobPage = html(`<main><h1>Backend Engineer</h1><p>${LONG}</p></main>`);
  const jsonLd = (data: object): string => `<script type="application/ld+json">${JSON.stringify(data)}</script>`;
  const withJobData = html(
    `<main><h1>Backend Engineer</h1><p>${LONG}</p></main>`,
    jsonLd({ '@type': 'JobPosting', title: 'Backend Engineer', hiringOrganization: 'Acme' }),
  );

  function gemini(result: JobReadResult) {
    const extract = vi.fn<GeminiExtractor['extract']>(() => Promise.resolve(result));
    return { ai: { extract }, extract };
  }
  const answer = (changes: Changes = {}): JobReadResult => ({ ok: true, reading: reading(changes) });
  const read = (page: string, result: JobReadResult, isLinkedIn = false) =>
    readJobPage({ html: page, isLinkedIn, ai: gemini(result).ai });

  it('gives the draft and the names of the dropped fields', async () => {
    const outcome = await read(jobPage, answer({ fields: { title: 'Backend Engineer', company: 'Acme' }, dropped: ['salary'] }));

    expect(outcome).toMatchObject({
      ok: true,
      data: { title: 'Backend Engineer', company: 'Acme', usedAi: true, aiModel: 'the-model' },
      dropped: ['salary'],
    });
  });

  it('fills in the application link, and shows Gemini the address behind "Apply here"', async () => {
    const { ai, extract } = gemini(answer({ fields: { title: 'Backend Engineer', applicationUrl: 'https://acme.com/apply/1' } }));
    const withLink = html(`<main><h1>Backend Engineer</h1><p>${LONG}</p><a href="/apply/1">Apply here</a></main>`);

    const outcome = await readJobPage({ html: withLink, url: 'https://acme.com/jobs/1', isLinkedIn: false, ai });

    expect(extract.mock.calls[0]?.[0]).toContain('Link: Apply here -> https://acme.com/apply/1');
    expect(outcome).toMatchObject({ ok: true, data: { applicationUrl: 'https://acme.com/apply/1' } });
  });

  it('shows Gemini a hidden contact address and copies the contact Gemini returns', async () => {
    const { ai, extract } = gemini(answer({ fields: { title: 'Backend Engineer', contactEmails: ['hr@acme.example'] } }));
    const withMailto = html(`<main><h1>Backend Engineer</h1><p>${LONG}</p><a href="mailto:hr@acme.example">Email HR</a></main>`);

    const outcome = await readJobPage({ html: withMailto, url: 'https://acme.com/jobs/1', isLinkedIn: false, ai });

    expect(extract.mock.calls[0]?.[0]).toContain('Link: Email HR -> mailto:hr@acme.example');
    expect(outcome).toMatchObject({
      ok: true,
      data: { contactEmails: ['hr@acme.example'], contactPhones: [], usedAi: true },
    });
  });

  it('shows Gemini the content of the page', async () => {
    const { ai, extract } = gemini(answer({ fields: { title: 'Backend Engineer' } }));

    await readJobPage({ html: withJobData, isLinkedIn: false, ai });

    expect(extract).toHaveBeenCalledOnce();
    expect(extract.mock.calls[0]?.[0]).toMatch(/^Heading: Backend Engineer\nJob data - title: Backend Engineer\n/);
  });

  it.each([
    ['JOB_LIST', 'JOB_LIST'],
    ['NO_JOB', 'NOTHING_EXTRACTED'],
  ] as const)('answers %s with %s, unless the site has data about one job', async (pageKind, code) => {
    // A value beside "this is not a job" would be about something else.
    const result = answer({ pageKind, fields: { location: 'Pune' } });

    expect(await read(jobPage, result)).toEqual({ ok: false, code });
    expect(await read(withJobData, result)).toMatchObject({
      ok: true,
      data: { title: 'Backend Engineer', company: 'Acme', location: null, usedAi: false },
    });
  });

  it('does not count job data without a title as a job', async () => {
    const untitled = html(`<p>${LONG}</p>`, jsonLd({ '@type': 'JobPosting', hiringOrganization: 'Acme' }));

    expect(await read(untitled, answer({ pageKind: 'NO_JOB' }))).toEqual({ ok: false, code: 'NOTHING_EXTRACTED' });
    expect(await read(untitled, { ok: false, reason: 'FAILED' })).toEqual({ ok: false, code: 'AI_UNAVAILABLE' });
  });

  it.each([
    ['AUTH', 'AI_KEY_REJECTED'],
    ['RATE_LIMIT', 'RATE_LIMITED'],
    ['FAILED', 'AI_UNAVAILABLE'],
    ['NOT_CONFIGURED', 'AI_UNAVAILABLE'],
  ] as const)('answers the Gemini failure %s with %s, unless the site has data about one job', async (reason, code) => {
    expect(await read(jobPage, { ok: false, reason })).toEqual({ ok: false, code });
    expect(await read(withJobData, { ok: false, reason })).toMatchObject({
      ok: true,
      data: { title: 'Backend Engineer', company: 'Acme', usedAi: false, aiModel: null },
      dropped: [],
    });
  });

  it.each([
    ['a blocked page', html('<div class="g-recaptcha"></div>'), false, 'ACCESS_RESTRICTED'],
    ['a LinkedIn page without a job or a post', html('<p>Sign in</p>'), true, 'ACCESS_RESTRICTED'],
    ['an empty page', html('<div id="root"></div>', ''), false, 'NOTHING_EXTRACTED'],
  ] as const)('does not ask Gemini about %s', async (_name, page, isLinkedIn, code) => {
    const { ai, extract } = gemini(answer());

    expect(await readJobPage({ html: page, isLinkedIn, ai })).toEqual({ ok: false, code });
    expect(extract).not.toHaveBeenCalled();
  });

  it('answers UNSUPPORTED_CONTENT for a page nested too deeply to read, without asking Gemini', async () => {
    const deep = html(`${'<div>'.repeat(20_000)}We build tools${'</div>'.repeat(20_000)}`);
    const { ai, extract } = gemini(answer());

    expect(await readJobPage({ html: deep, isLinkedIn: false, ai })).toEqual({ ok: false, code: 'UNSUPPORTED_CONTENT' });
    expect(extract).not.toHaveBeenCalled();
  }, 20_000);

  it('finds nothing when the page has one job but no value or text of it', async () => {
    expect(await read(html('', '<title>Careers</title>'), answer())).toEqual({ ok: false, code: 'NOTHING_EXTRACTED' });
  });

  it('reads a LinkedIn post, which has no job data of its own', async () => {
    const post = html('<p data-test-id="main-feed-activity-card__commentary">We are hiring a Backend Engineer in Pune.</p>');

    expect(await read(post, answer({ fields: { title: 'Backend Engineer', location: 'Pune' } }), true)).toMatchObject({
      ok: true,
      data: { title: 'Backend Engineer', location: 'Pune', description: 'We are hiring a Backend Engineer in Pune.' },
    });
  });

  it('copies the description from the numbered lines of the page content', async () => {
    const outcome = await read(jobPage, answer({ description: { firstLine: 4, lastLine: 5 } }));

    expect(outcome.ok).toBe(true);
    if (!outcome.ok) {
      return;
    }
    expect(outcome.data.description).toContain('Backend Engineer\nWe build reliable');
    expect(outcome.data.description).not.toContain('Page title:');
    expect(outcome.data.description).not.toContain('Heading:');
  });

  describe('readPageContent with keepLists', () => {
    it('turns a job list into a draft with only the visible text when keepLists is on', async () => {
      const { ai } = gemini(answer({ pageKind: 'JOB_LIST' }));

      expect(await readPageContent(page(), ai, { keepLists: true })).toMatchObject({
        ok: true,
        data: { title: null, company: null, description: TEXT, usedAi: false, aiModel: null },
        dropped: [],
      });
      expect(await readPageContent(page(), ai)).toEqual({ ok: false, code: 'JOB_LIST' });
    });

    it('still answers NO_JOB with NOTHING_EXTRACTED, and lets the site job data win', async () => {
      const noJob = gemini(answer({ pageKind: 'NO_JOB' })).ai;
      expect(await readPageContent(page(), noJob, { keepLists: true })).toEqual({
        ok: false,
        code: 'NOTHING_EXTRACTED',
      });

      const withJob = gemini(answer({ pageKind: 'JOB_LIST' })).ai;
      const jobData = { ...NO_JOB_DATA, title: 'Backend Engineer' };
      expect(await readPageContent(page({ jobData }), withJob, { keepLists: true })).toMatchObject({
        ok: true,
        data: { title: 'Backend Engineer' },
      });
    });
  });
});
