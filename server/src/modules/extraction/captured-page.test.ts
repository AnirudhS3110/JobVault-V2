import { describe, expect, it } from 'vitest';
import { toCapturedPage } from './captured-page.js';
import type { ICapturedPost } from './extraction.model.js';

const base: ICapturedPost = {
  kind: 'POST',
  text: 'We are hiring a React Developer in Bengaluru.',
  cutOff: false,
  author: 'Asha R.',
  title: null,
  company: null,
  location: null,
};

describe('toCapturedPage', () => {
  it('turns a post into page content with its author as the title fact', () => {
    const page = toCapturedPage(base);

    expect(page.visibleText).toBe(base.text);
    expect(page.jobData).toBeNull();
    expect(page.content).toBe(`Page title: LinkedIn post by Asha R.\n\n${base.text}`);
    expect(page.visibleTextFirstLine).toBe(3);
  });

  it('leaves out the title fact for a post without an author', () => {
    const page = toCapturedPage({ ...base, author: null });

    expect(page.content).toBe(base.text);
    expect(page.visibleTextFirstLine).toBe(1);
  });

  it('gives a job its title, company and location as job data', () => {
    const page = toCapturedPage({
      kind: 'JOB',
      text: 'Build APIs.',
      cutOff: false,
      author: null,
      title: 'Backend Engineer',
      company: 'Acme',
      location: 'Remote',
    });

    expect(page.visibleText).toBe('Build APIs.');
    expect(page.jobData).toMatchObject({
      title: 'Backend Engineer',
      company: 'Acme',
      location: 'Remote',
      description: null,
      skills: [],
    });
    expect(page.content).toContain('Job data - title: Backend Engineer');
    expect(page.content).toContain('Job data - company: Acme');
    expect(page.content).toContain('Job data - location: Remote');
    expect(page.content).toContain('Build APIs.');
  });

  it('has no job data for a job without a title, or for a page', () => {
    expect(toCapturedPage({ ...base, kind: 'JOB', title: null }).jobData).toBeNull();
    expect(
      toCapturedPage({
        kind: 'PAGE',
        text: '',
        cutOff: false,
        author: null,
        title: 'Careers',
        company: 'Acme',
        location: null,
      }).jobData,
    ).toBeNull();
  });
});
