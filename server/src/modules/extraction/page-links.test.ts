import { describe, expect, it } from 'vitest';
import { extractFromHtml } from './extractors.js';
import { checkAnswer } from './gemini.client.js';
import { extractFromLinkedIn } from './linkedin-extractor.js';

const PAGE_URL = 'https://acme.com/jobs/1';
const content = (body: string): string =>
  extractFromHtml(`<html><body><main><h1>Engineer</h1>${body}</main></body></html>`, PAGE_URL).content;
const found = (applicationUrl: unknown, text: string) => {
  const { fields, dropped } = checkAnswer({ pageKind: 'ONE_JOB', applicationUrl }, text);
  return { url: fields.applicationUrl, dropped };
};

describe('links that may be the way to apply', () => {
  it('shows the address behind words, completes a relative one and leaves other links out', () => {
    const text = content(
      '<p>Apply <a href="https://forms.gle/AbC">here</a> or <a href="/apply/1?x=1&amp;y=2">Apply now</a>.</p>' +
        '<a href="https://acme.com/blog">Our blog</a><a href="mailto:hr@acme.com">Apply by email</a>' +
        '<a href="#form">Apply</a><a href="javascript:go()">Apply</a>',
    );
    expect(text.split('\n').filter((line) => line.startsWith('Link:'))).toEqual([
      'Link: here -> https://forms.gle/AbC',
      'Link: Apply now -> https://acme.com/apply/1?x=1&y=2',
      'Link: Apply by email -> mailto:hr@acme.com',
    ]);
  });

  it('gives mailto: and tel: links without the query, decoded safely, at most five', () => {
    const text = content(
      '<a href="mailto:hr%40acme.com?subject=Apply%20now">Email HR</a>' +
        '<a href="tel:+91%2098765%2043210?text=Hi">Call HR</a>' +
        '<a href="mailto:broken%ZZ@acme.com">Broken</a>' +
        Array.from({ length: 6 }, (_item, index) => `<a href="mailto:hr${index}@acme.com">Email ${index}</a>`).join(''),
    );
    const lines = text.split('\n').filter((line) => line.startsWith('Link:'));

    expect(lines).toContain('Link: Email HR -> mailto:hr@acme.com');
    expect(lines).toContain('Link: Call HR -> tel:+91 98765 43210');
    expect(text).not.toContain('subject=');
    expect(text).not.toContain('text=Hi');
    expect(lines.join('\n')).not.toContain('Broken');
    expect(lines.filter((line) => line.includes('mailto:')).length).toBeLessThanOrEqual(5);
    expect(lines).toHaveLength(5);
  });

  it('skips a hidden address that the text already shows', () => {
    const text = 'Write to hr@acme.com or call +91 98765 43210.';
    const page = content(
      '<p>Write to hr@acme.com or call +91 98765 43210.</p>' +
        '<a href="mailto:hr@acme.com">Email HR</a>' +
        '<a href="tel:+919876543210">Call HR</a>',
    );

    expect(page).toContain(text);
    expect(page).not.toContain('Link:');
  });

  it('does not repeat an address the text already shows', () => {
    expect(content('<a href="https://forms.gle/AbC">https://forms.gle/AbC</a>')).not.toContain('Link:');
  });

  it('reads the real address behind a LinkedIn redirect', () => {
    const html =
      '<h1 class="topcard__title">Engineer</h1><div class="show-more-less-html__markup">Apply ' +
      '<a href="https://www.linkedin.com/redir/redirect?url=https%3A%2F%2Fforms%2Egle%2FAbC&amp;trk=x">here</a></div>';
    expect(extractFromLinkedIn(html)?.content).toContain('Link: here -> https://forms.gle/AbC');
  });
});

describe('the application link Gemini answers', () => {
  it.each([
    ['https://acme.com/apply?id=7', 'Apply at https://acme.com/apply?id=7.', 'https://acme.com/apply?id=7'],
    ['forms.gle/AbC', 'Form: forms.gle/AbC', 'https://forms.gle/AbC'],
    ['https://forms.gle/AbC', 'Link: here -> https://forms.gle/AbC', 'https://forms.gle/AbC'],
  ])('accepts %s when the page has it', (answer, text, url) => {
    expect(found(answer, text)).toEqual({ url, dropped: [] });
  });

  it.each([
    ['https://evil.com/apply', 'Apply at https://acme.com/apply'],
    ['https://acme.com/apply', 'Apply at https://acme.com/apply?id=7'],
    ['javascript:alert(1)', 'javascript:alert(1)'],
    ['https://acme.com@evil.com/', 'https://acme.com@evil.com/'],
    ['mailto:hr@acme.com', 'Link: Email HR -> mailto:hr@acme.com'],
    ['tel:+919876543210', 'Link: Call HR -> tel:+91 98765 43210'],
    [42, 'Apply at https://acme.com/apply'],
  ])('drops %s', (answer, text) => {
    expect(found(answer, text)).toEqual({ url: null, dropped: ['applicationUrl'] });
  });

  it('is empty, not dropped, when the page has none', () => {
    expect(found(null, 'No link')).toEqual({ url: null, dropped: [] });
  });

  it('never lets a word inside an address support another field', () => {
    const { fields } = checkAnswer({ pageKind: 'ONE_JOB', locations: ['remote'] }, 'Link: here -> https://acme.com/remote');
    expect(fields.location).toBeNull();
  });

  it('never lets a word inside a hidden contact link support another field', () => {
    const { fields } = checkAnswer(
      { pageKind: 'ONE_JOB', locations: ['remote'], skills: ['acme'] },
      'Link: Email remote -> mailto:remote@acme.com',
    );
    expect(fields.location).toBeNull();
    expect(fields.skills).toEqual([]);
  });
});
