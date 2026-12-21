import { describe, expect, it } from 'vitest';
import { extractFromHtml, looksLikeAccessBarrier } from './extractors.js';
import { extractFromLinkedIn } from './linkedin-extractor.js';

// The markup of real public pages (read on 2026-12-18), cut down and with invented content.
const signInForm =
  '<form><input type="password" name="session_password"><p>Join or sign in to find your next job</p></form>' +
  '<textarea class="g-recaptcha-response"></textarea>';

const jobPage = `<html><head><title>Intern at Acme | LinkedIn Jobs</title></head><body>${signInForm}
  <h1 class="top-card-layout__title topcard__title">Software Intern</h1>
  <span class="topcard__flavor"><a class="topcard__org-name-link"> Acme </a></span>
  <span class="topcard__flavor topcard__flavor--bullet"> Chennai, Tamil Nadu, India </span>
  <figure class="topcard__flavor--metadata topcard__flavor--bullet">Over 200 applicants</figure>
  <div class="show-more-less-html__markup"><p>Build internal tools.</p><ul><li>Python</li><li>SQL</li></ul></div>
  <ul><li class="description__job-criteria-item"><h3>Seniority level</h3><span>Internship</span></li>
  <li class="description__job-criteria-item"><h3> Employment type </h3><span> Full-time </span></li></ul></body></html>`;

const postPage = `<html><body>${signInForm}<h1>Jane’s Post</h1><article>
  <p data-test-id="main-feed-activity-card__commentary">We're #hiring a Backend Engineer.<br>Apply by email.</p>
  <p class="attributed-text-segment-list__content">A comment by somebody else</p></article></body></html>`;

describe('extractFromLinkedIn', () => {
  it('reads a job page: the job only, not the sign-in form around it', () => {
    const result = extractFromLinkedIn(jobPage);

    expect(result?.jobData).toMatchObject({
      title: 'Software Intern',
      company: 'Acme',
      location: 'Chennai, Tamil Nadu, India',
      employmentType: 'Full-time',
      experience: null,
      salary: null,
    });
    expect(result?.jobData?.description).toMatch(/^Build internal tools\.\s+Python\s+SQL$/);
    expect(result?.visibleText).toBe(result?.jobData?.description);
    expect(result?.content).toMatch(
      /^Job data - title: Software Intern\nJob data - company: Acme\nJob data - location: Chennai, Tamil Nadu, India\nJob data - employment type: Full-time\n\nBuild internal tools\.\s+Python\s+SQL$/,
    );
  });

  it('reads the text of a post, without comments, and does not invent a title or company', () => {
    const result = extractFromLinkedIn(postPage);

    expect(result?.jobData).toBeNull();
    expect(result?.visibleText).toMatch(/^We're #hiring a Backend Engineer\.\s+Apply by email\.$/);
    expect(result?.content).toBe(result?.visibleText);
  });

  it('returns null for a page that shows neither, such as the sign-in page', () => {
    expect(extractFromLinkedIn(`<html><body>${signInForm}</body></html>`)).toBeNull();
    expect(extractFromLinkedIn('')).toBeNull();
  });

  it('is needed because readable LinkedIn pages look like a barrier to the general check', () => {
    expect(looksLikeAccessBarrier(postPage, extractFromHtml(postPage))).toBe(true);
  });
});
