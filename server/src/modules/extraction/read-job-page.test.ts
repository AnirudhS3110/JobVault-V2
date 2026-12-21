import { describe, expect, it, vi } from 'vitest';
import { extractedJobDataSchema } from './extraction.data.js';
import type { PageExtraction } from './extractors.js';
import { checkAnswer, type GeminiExtractor, type JobReading, type JobReadResult } from './gemini.client.js';
import type { SiteJobData } from './job-data.js';
import { buildDraft, readJobPage } from './read-job-page.js';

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
  experience: null,
  salary: null,
  internshipDuration: null,
  skills: [],
  closingDate: null,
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
        description: { start: 'We build', end: 'by email.' },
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
      applicationUrl: null,
      usedAi: true,
      aiModel: 'the-model',
    });
    expect(extractedJobDataSchema.safeParse(draft).success).toBe(true);
  });

  it.each<[string, Changes]>([
    ['skills', { fields: { skills: ['Go'] } }],
    ['a closing date', { fields: { closingDate: '2027-03-31' } }],
    ['the description marks', { description: { start: 'We build', end: 'by email.' } }],
  ])('says that Gemini helped when it gave only %s', (_name, changes) => {
    expect(buildDraft(page(), reading(changes))).toMatchObject({ usedAi: true, aiModel: 'the-model' });
  });

  it('does not say that Gemini helped when it added nothing', () => {
    const jobData = { ...NO_JOB_DATA, title: 'Backend Engineer', description: 'From the site.' };
    const unused = reading({ fields: { title: 'Other' }, description: { start: 'We build', end: 'by email.' } });

    expect(buildDraft(page({ jobData }), unused)).toMatchObject({ usedAi: false, aiModel: null });
    expect(buildDraft(page({ jobData }), null)).toMatchObject({ usedAi: false, aiModel: null });
    expect(buildDraft(page(), reading())).toMatchObject({ usedAi: false, aiModel: null });
  });

  const describedBy = (start: string, end: string, visibleText = TEXT): string | null =>
    buildDraft(page({ visibleText }), reading({ description: { start, end } })).description;

  it('copies the description from the page, from the first mark to the last', () => {
    expect(describedBy('We build tools for', 'Apply by email.')).toBe(
      'We build tools\nfor schools. You know Go.\nApply by email.',
    );
    expect(describedBy('WE BUILD', 'you know go.')).toBe('We build tools\nfor schools. You know Go.');
  });

  it('copies a description so short that both marks are the same words', () => {
    expect(describedBy('You know Go.', 'You know Go.')).toBe('You know Go.');
  });

  it.each([
    ['the start is not on the page', 'We make tools', 'Apply by email.'],
    ['the end is not on the page', 'We build tools', 'Call us.'],
    ['the end stands before the start', 'Apply by email.', 'We build tools'],
  ])('uses the whole visible text when %s', (_name, start, end) => {
    expect(describedBy(start, end)).toBe(TEXT);
  });

  it('reads the marks as plain words, not as a pattern', () => {
    expect(describedBy('C++ (and', 'Go?', 'Intro. C++ (and\nmaybe) Go? End.')).toBe('C++ (and\nmaybe) Go?');
    expect(describedBy('.*', '.*')).toBe(TEXT);
  });

  it('has no description when the page shows no text', () => {
    expect(buildDraft(page({ visibleText: '' }), reading()).description).toBeNull();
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

  it('still gives the draft from the site job data when an answer has a 4,000-word mark', async () => {
    const start = Array.from({ length: 4000 }, (_item, index) => `word${index}`).join(' ');
    const checked = checkAnswer(
      {
        pageKind: 'ONE_JOB',
        title: null,
        company: null,
        locations: [],
        employmentType: null,
        experience: null,
        salary: null,
        internshipDuration: null,
        skills: [],
        closingDate: null,
        descriptionStart: start,
        descriptionEnd: 'End.',
      },
      LONG,
    );

    const outcome = await read(withJobData, { ok: true, reading: { ...checked, model: 'the-model' } });

    expect(outcome).toMatchObject({ ok: true, data: { title: 'Backend Engineer', company: 'Acme' } });
  });
});
