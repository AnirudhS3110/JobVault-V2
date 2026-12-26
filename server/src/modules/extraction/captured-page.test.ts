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

  it('keeps POST by for a post from any other website, and leaves out the title fact without an author', () => {
    const page = toCapturedPage(base, 'https://x.com/asha/status/1');

    expect(page.content).toBe(`Page title: Post by Asha R.\n\n${base.text}`);
    expect(page.visibleTextFirstLine).toBe(3);
    expect(toCapturedPage({ ...base, author: null }, 'https://x.com/asha/status/1').content).toBe(base.text);
  });

  it('uses LinkedIn post by for a LinkedIn address (also country hosts and short links) or a missing one', () => {
    for (const sourceUrl of [
      null,
      'https://www.linkedin.com/feed/update/urn:li:activity:1',
      'https://in.linkedin.com/posts/jane_hiring-1',
      'https://lnkd.in/abc',
    ]) {
      expect(toCapturedPage(base, sourceUrl).content).toBe(`Page title: LinkedIn post by Asha R.\n\n${base.text}`);
    }
  });

  it('uses Post by for a malformed address', () => {
    expect(toCapturedPage(base, 'not a url').content).toBe(`Page title: Post by Asha R.\n\n${base.text}`);
  });

  it('gives a job from a website its title, company and location as job data', () => {
    const page = toCapturedPage(
      {
        kind: 'JOB',
        text: 'Build APIs.',
        cutOff: false,
        author: null,
        title: 'Backend Engineer',
        company: 'Acme',
        location: 'Remote',
      },
      'https://jobs.example.com/role/42',
    );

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
    expect(page.content).not.toContain('Post by');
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
