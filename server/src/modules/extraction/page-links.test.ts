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
    ]);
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
});
