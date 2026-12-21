import { describe, expect, it } from 'vitest';
import { extractedJobDataSchema } from './extraction.data.js';
import { extractFromHtml, looksLikeAccessBarrier, MAX_PAGE_TEXT_CHARS } from './extractors.js';

function page(head: string, body = ''): string {
  return `<!doctype html><html><head><title>Careers</title>${head}</head><body>${body}</body></html>`;
}

function jsonLd(value: unknown): string {
  return `<script type="application/ld+json">${JSON.stringify(value)}</script>`;
}

const LONG_TEXT = 'We build reliable payment systems and need someone who enjoys owning services end to end. '.repeat(3);

describe('JSON-LD JobPosting', () => {
  const posting = {
    '@context': 'https://schema.org',
    '@type': 'JobPosting',
    title: 'Backend Engineer',
    description: '<p>Build <b>APIs</b>.</p><ul><li>Node.js</li><li>MongoDB</li></ul>',
    hiringOrganization: { '@type': 'Organization', name: 'Acme Corp' },
    jobLocation: {
      '@type': 'Place',
      address: { addressLocality: 'Chennai', addressRegion: 'Tamil Nadu', addressCountry: 'IN' },
    },
    employmentType: ['FULL_TIME', 'CONTRACTOR'],
    baseSalary: {
      '@type': 'MonetaryAmount',
      currency: 'INR',
      value: { '@type': 'QuantitativeValue', minValue: 800000, maxValue: 1200000, unitText: 'YEAR' },
    },
    validThrough: '2027-03-31T23:59:59Z',
    skills: 'Node.js, MongoDB; node.js',
    experienceRequirements: { '@type': 'OccupationalExperienceRequirements', monthsOfExperience: 24 },
  };

  it('reads every supported field', () => {
    const { data, hasJobPosting } = extractFromHtml(page(jsonLd(posting)));

    expect(hasJobPosting).toBe(true);
    expect(data).toMatchObject({
      title: 'Backend Engineer',
      company: 'Acme Corp',
      location: 'Chennai, Tamil Nadu, IN',
      employmentType: 'Full-time, Contract',
      salary: 'INR 800000–1200000 per year',
      closingDate: '2027-03-31',
      skills: ['Node.js', 'MongoDB'],
      experience: '2 years',
      usedAi: false,
      aiModel: null,
    });
    expect(data.description).toContain('Build APIs.');
    expect(data.description).toContain('Node.js\nMongoDB');
    expect(data.description).not.toMatch(/<|>/);
  });

  it('produces data that passes the stored-data schema', () => {
    const { data } = extractFromHtml(page(jsonLd(posting)));

    expect(extractedJobDataSchema.safeParse(data).success).toBe(true);
  });

  it('finds the posting inside @graph and arrays, and with a list of types', () => {
    const graph = { '@graph': [{ '@type': 'WebSite', name: 'Site' }, { ...posting, '@type': ['JobPosting', 'Thing'] }] };

    expect(extractFromHtml(page(jsonLd(graph))).data.title).toBe('Backend Engineer');
    expect(extractFromHtml(page(jsonLd([{ '@type': 'Organization' }, posting]))).data.title).toBe('Backend Engineer');
  });

  it('survives malformed JSON-LD next to a valid block', () => {
    const html = page(`<script type="application/ld+json">{ not json </script>${jsonLd(posting)}`);

    expect(extractFromHtml(html).data.title).toBe('Backend Engineer');
  });

  it('handles markup that is escaped inside the JSON string', () => {
    const escaped = { ...posting, description: '&lt;p&gt;Escaped &lt;b&gt;markup&lt;/b&gt; here&lt;/p&gt;' };

    const { data } = extractFromHtml(page(jsonLd(escaped)));

    expect(data.description).toBe('Escaped markup here');
  });

  it('marks remote work and leaves unstated fields null', () => {
    const minimal = { '@type': 'JobPosting', title: 'Intern', jobLocationType: 'TELECOMMUTE' };

    const { data } = extractFromHtml(page(jsonLd(minimal)));

    expect(data).toMatchObject({
      title: 'Intern',
      company: null,
      location: 'Remote',
      salary: null,
      employmentType: null,
      experience: null,
      closingDate: null,
      applicationUrl: null,
      internshipDuration: null,
      skills: [],
    });
  });

  it('ignores an unparseable closing date and a salary without numbers', () => {
    const odd = { '@type': 'JobPosting', title: 'Dev', validThrough: 'soon', baseSalary: { currency: 'USD', value: {} } };

    const { data } = extractFromHtml(page(jsonLd(odd)));

    expect(data.closingDate).toBeNull();
    expect(data.salary).toBeNull();
  });

  it('prefers JSON-LD over what the visible page says', () => {
    const html = page(jsonLd(posting), `<h1>Something else entirely</h1><p>${LONG_TEXT}</p>`);

    expect(extractFromHtml(html).data.title).toBe('Backend Engineer');
  });
});

describe('metadata and visible text', () => {
  it('uses the first heading as the title and the main text as the description', () => {
    const html = page('', `<nav>Home Jobs</nav><main><h1>Platform Engineer</h1><p>${LONG_TEXT}</p></main><footer>Copyright</footer>`);

    const { data, hasJobPosting } = extractFromHtml(html);

    expect(hasJobPosting).toBe(false);
    expect(data.title).toBe('Platform Engineer');
    expect(data.description).toContain('reliable payment systems');
    expect(data.description).not.toContain('Home Jobs');
    expect(data.description).not.toContain('Copyright');
    expect(data.company).toBeNull();
  });

  it('falls back to og:title, then the document title', () => {
    expect(extractFromHtml(page('<meta property="og:title" content="Data Analyst">')).data.title).toBe('Data Analyst');
    expect(extractFromHtml(page('')).data.title).toBe('Careers');
  });

  it('uses the meta description when the page has almost no visible text', () => {
    const html = page('<meta name="description" content="Join our team as a designer.">', '<div id="root"></div>');

    expect(extractFromHtml(html).data.description).toBe('Join our team as a designer.');
  });

  it('returns null description for an empty single-page-app shell', () => {
    const { data, pageText } = extractFromHtml(page('', '<div id="root"></div><script>window.x=1</script>'));

    expect(data.description).toBeNull();
    expect(pageText).toBe('');
  });

  it('never returns markup or script content, and strips control characters', () => {
    const html = page(
      '',
      `<main><h1>Dev\u0007 <img src=x onerror=alert(1)></h1><script>alert("x")</script><style>p{}</style><p>${LONG_TEXT}</p></main>`,
    );

    const { data, pageText } = extractFromHtml(html);

    expect(data.title).toBe('Dev');
    expect(pageText).not.toContain('alert');
    expect(pageText).not.toContain('p{}');
    expect(pageText.includes('<') || pageText.includes(String.fromCharCode(7))).toBe(false);
  });

  it('caps the page text', () => {
    const html = page('', `<main><p>${'word '.repeat(10_000)}</p></main>`);

    expect(extractFromHtml(html).pageText.length).toBeLessThanOrEqual(MAX_PAGE_TEXT_CHARS);
  });

  it('does not throw on empty or non-HTML input', () => {
    expect(extractFromHtml('').data.title).toBeNull();
    expect(extractFromHtml('plain text, no tags').data.title).toBeNull();
  });
});

describe('looksLikeAccessBarrier', () => {
  it.each([
    ['a reCAPTCHA widget', page('', '<div class="g-recaptcha" data-sitekey="k"></div>')],
    ['an hCaptcha script', page('<script src="https://js.hcaptcha.com/1/api.js"></script>')],
    ['a Cloudflare challenge page', '<html><head><title>Just a moment...</title></head><body></body></html>'],
    ['a short page with a password field', page('', '<form><input type="password" name="p"></form><p>Sign in</p>')],
  ])('flags %s', (_label, html) => {
    expect(looksLikeAccessBarrier(html, false)).toBe(true);
  });

  it('does not flag an ordinary job page, even with a search box and newsletter form', () => {
    const html = page('', `<main><h1>Engineer</h1><p>${LONG_TEXT}</p></main><form><input type="email"></form>`);

    expect(looksLikeAccessBarrier(html, false)).toBe(false);
  });

  it('does not flag a long page that merely has a login field in its header', () => {
    const html = page('', `<main><p>${LONG_TEXT.repeat(20)}</p></main><form><input type="password"></form>`);

    expect(looksLikeAccessBarrier(html, false)).toBe(false);
  });

  it('never flags a page that has real JobPosting data', () => {
    const html = page(`${jsonLd({ '@type': 'JobPosting', title: 'Dev' })}<div class="g-recaptcha"></div>`);

    expect(looksLikeAccessBarrier(html, true)).toBe(false);
  });
});

describe('page text for the language model', () => {
  const jsonLd = (description: string) =>
    `<script type="application/ld+json">${JSON.stringify({ '@type': 'JobPosting', title: 'Engineer', description })}</script>`;

  it('includes a description that only the JSON-LD has', () => {
    const { pageText } = extractFromHtml(page(jsonLd('<p>Needs 3+ years of Go.</p>'), '<main><h1>Engineer</h1></main>'));

    expect(pageText).toContain('Needs 3+ years of Go.');
    expect(pageText).toContain('Engineer');
  });

  it('does not repeat a description the page already shows', () => {
    const { pageText } = extractFromHtml(page(jsonLd('<p>Needs 3+ years of Go.</p>'), '<main><p>Needs 3+ years of Go.</p></main>'));

    expect(pageText.split('3+ years')).toHaveLength(2);
  });

  it('keeps the cap', () => {
    const { pageText } = extractFromHtml(page(jsonLd('word '.repeat(6000)), '<main><p>Visible</p></main>'));

    expect(pageText.length).toBeLessThanOrEqual(MAX_PAGE_TEXT_CHARS);
  });
});
