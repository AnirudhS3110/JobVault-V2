import { describe, expect, it } from 'vitest';
import { EMPTY_EXTRACTED_DATA, extractedJobDataSchema } from './extraction.data.js';
import { extractFromHtml, looksLikeAccessBarrier, MAX_PAGE_TEXT_CHARS } from './extractors.js';
import { isStated } from './gemini.grounding.js';

function page(head: string, body = ''): string {
  return `<!doctype html><html><head><title>Careers</title>${head}</head><body>${body}</body></html>`;
}

function jsonLd(value: unknown): string {
  return `<script type="application/ld+json">${JSON.stringify(value)}</script>`;
}

const LONG_TEXT = 'We build reliable payment systems and need someone who enjoys owning services end to end. '.repeat(3);
/** Long enough to be a whole job on its own. */
const FULL_TEXT = LONG_TEXT.repeat(8);

const lines = (content: string): string[] => content.split('\n');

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
    const { jobData } = extractFromHtml(page(jsonLd(posting)));

    expect(jobData).toMatchObject({
      title: 'Backend Engineer',
      company: 'Acme Corp',
      location: 'Chennai, Tamil Nadu, IN',
      employmentType: 'Full-time, Contract',
      salary: 'INR 800000–1200000 per year',
      closingDate: '2027-03-31',
      skills: ['Node.js', 'MongoDB'],
      experience: '2 years',
    });
    expect(jobData?.description).toContain('Build APIs.');
    expect(jobData?.description).toContain('Node.js\nMongoDB');
    expect(jobData?.description).not.toMatch(/<|>/);
  });

  it('produces data that passes the stored-data schema', () => {
    const { jobData } = extractFromHtml(page(jsonLd(posting)));

    expect(extractedJobDataSchema.safeParse({ ...EMPTY_EXTRACTED_DATA, ...jobData }).success).toBe(true);
  });

  it('finds the posting inside @graph and arrays, and with a list of types', () => {
    const graph = { '@graph': [{ '@type': 'WebSite', name: 'Site' }, { ...posting, '@type': ['JobPosting', 'Thing'] }] };

    expect(extractFromHtml(page(jsonLd(graph))).jobData?.title).toBe('Backend Engineer');
    expect(extractFromHtml(page(jsonLd([{ '@type': 'Organization' }, posting]))).jobData?.title).toBe('Backend Engineer');
  });

  it('survives malformed JSON-LD next to a valid block', () => {
    const html = page(`<script type="application/ld+json">{ not json </script>${jsonLd(posting)}`);

    expect(extractFromHtml(html).jobData?.title).toBe('Backend Engineer');
  });

  it('handles markup that is escaped inside the JSON string', () => {
    const escaped = { ...posting, description: '&lt;p&gt;Escaped &lt;b&gt;markup&lt;/b&gt; here&lt;/p&gt;' };

    const { jobData } = extractFromHtml(page(jsonLd(escaped)));

    expect(jobData?.description).toBe('Escaped markup here');
  });

  it('marks remote work and leaves unstated fields null', () => {
    const minimal = { '@type': 'JobPosting', title: 'Intern', jobLocationType: 'TELECOMMUTE' };

    const { jobData } = extractFromHtml(page(jsonLd(minimal)));

    expect(jobData).toEqual({
      title: 'Intern',
      company: null,
      description: null,
      location: 'Remote',
      salary: null,
      employmentType: null,
      experience: null,
      closingDate: null,
      internshipDuration: null,
      skills: [],
    });
  });

  it('ignores an unparseable closing date and a salary without numbers', () => {
    const odd = { '@type': 'JobPosting', title: 'Dev', validThrough: 'soon', baseSalary: { currency: 'USD', value: {} } };

    const { jobData } = extractFromHtml(page(jsonLd(odd)));

    expect(jobData?.closingDate).toBeNull();
    expect(jobData?.salary).toBeNull();
  });

  it.each([
    ['page title', '<meta property="og:title" content="Backend Engineer at Acme Corp">', '<h1>Job details</h1>'],
    ['main heading', '', '<h1>Backend Engineer</h1>'],
    ['h2, on a page without an h1', '', '<h2>Backend Engineer</h2>'],
  ])('uses the %s to find the posting of this page among similar jobs', (_name, head, body) => {
    const similar = { ...posting, title: 'Data Analyst', hiringOrganization: { name: 'Globex' } };

    const { jobData } = extractFromHtml(page(jsonLd([similar, posting]) + head, body));

    expect(jobData).toMatchObject({ title: 'Backend Engineer', company: 'Acme Corp' });
  });

  it('has no job data when the postings are all similar jobs, even when their titles are shown in a list', () => {
    const similar = ['Data Analyst', 'Designer'].map((title) => ({ ...posting, title }));
    const body = `<main><h1>Backend Engineer</h1><p>${FULL_TEXT}</p><h2>Similar jobs</h2><h3>Data Analyst</h3><h3>Designer</h3></main>`;

    expect(extractFromHtml(page(jsonLd(similar), body)).jobData).toBeNull();
  });
});

describe('the visible text', () => {
  const visible = (body: string): string => extractFromHtml(page('', body)).visibleText;

  it('keeps neighbouring tags apart, so a value can be found on the page', () => {
    const { content } = extractFromHtml(page('', '<div><span>internship</span><span>Bangalore</span><b>Programming</b></div>'));

    expect(isStated('Bangalore', content)).toBe(true);
    expect(isStated('internship', content)).toBe(true);
    expect(isStated('Programming', content)).toBe(true);
  });

  it.each([
    ['a word split inside itself', '<p><b>J</b>ava</p>', 'Java'],
    ['a split at the end', '<p>Java<b>Script</b></p>', 'JavaScript'],
    ['a line break hint', '<p>Java<wbr>Script</p>', 'JavaScript'],
    ['a framework comment', '<p>Full-<!-- -->time</p>', 'Full-time'],
    ['punctuation in its own tag', '<p><span>Pune</span><span>, India</span></p>', 'Pune, India'],
    ['text before a block', '<div>Remote<div>Pune</div></div>', 'Remote\nPune'],
    ['table cells', '<table><tr><td>Location</td><td>Pune</td></tr></table>', 'Location Pune'],
    ['a list of terms', '<dl><dt>Location</dt><dd>Pune</dd></dl>', 'Location\nPune'],
    ['an icon between words', '<p>Pune<svg><title>dot</title></svg>Remote</p>', 'Pune Remote'],
  ])('reads %s', (_name, body, expected) => {
    expect(visible(body)).toBe(expected);
  });

  it('keeps a header in the main content, and drops the one of the site', () => {
    const text = visible(
      `<header>Acme home <a>Blog</a></header><main><header><h1>Engineer</h1><p>Location: Pune</p></header><p>${LONG_TEXT}</p></main>`,
    );

    expect(text).toContain('Location: Pune');
    expect(text).not.toContain('Blog');
  });

  it('keeps a header that holds the title of the job, outside the main content', () => {
    const { visibleText, content } = extractFromHtml(
      page('', `<header><h1>Engineer</h1><p>Pune</p></header><main><h2>Description</h2><p>${FULL_TEXT}</p></main>`),
    );

    expect(visibleText).toContain('Pune');
    expect(content).toContain('Heading: Engineer');
  });

  it.each([
    ['with the title in it', `<form><h1>Engineer</h1><p>${LONG_TEXT}</p></form>`],
    ['without a heading', `<form><div>Engineer</div><p>${LONG_TEXT}</p></form>`],
    ['below the name of the site', `<h1>Acme</h1><form><div>Engineer</div><p>${LONG_TEXT}</p></form>`],
  ])('keeps a form that wraps the page, %s', (_name, body) => {
    expect(visible(body)).toContain('payment systems');
  });

  it.each([
    ['a small one', '<label>First name</label>'],
    ['one with its own title', '<h1>Apply now</h1><label>First name</label>'],
    ['one longer than the job', `<label>First name</label><ul>${'<li>Country name</li>'.repeat(300)}</ul>`],
  ])('drops an apply form, %s', (_name, fields) => {
    const text = visible(`<main><h1>Engineer</h1><p>${LONG_TEXT.repeat(2)}</p><form>${fields}</form></main>`);

    expect(text).toContain('payment systems');
    expect(text).not.toContain('First name');
  });

  it.each([
    ['a hidden element', '<div hidden>Secret</div>'],
    ['an element without display', '<div style="color:red; display: none">Secret</div>'],
    ['an invisible element', '<div style="visibility:hidden">Secret</div>'],
    ['a closed dialog', '<dialog>Secret</dialog>'],
    ['a cookie notice', '<div class="cookie-banner"><h1>Secret</h1></div>'],
    ['a consent box', '<div id="onetrust-consent-sdk">Secret</div>'],
    ['a dialog about cookies', '<div role="dialog">We use cookies. Secret</div>'],
    ['a menu', '<nav>Secret</nav>'],
    ['a footer', '<footer>Secret</footer>'],
    ['the name of an icon', '<i class="google-material-icons" aria-hidden="true">Secret</i>'],
    ['a list of choices', '<select><option>Secret</option></select>'],
    ['a script', '<script>Secret</script>'],
    ['a style', '<style>Secret</style>'],
  ])('drops %s', (_name, extra) => {
    const { content } = extractFromHtml(page('', `${extra}<main><h1>Engineer</h1>${extra}<p>${LONG_TEXT}</p></main>`));

    expect(content).toContain('reliable payment systems');
    expect(content).not.toContain('Secret');
  });

  it('keeps a page whose wrapper only mentions cookies in its name', () => {
    expect(visible(`<div class="has-cookie-banner"><h1>Engineer</h1><p>${LONG_TEXT}</p></div>`)).toContain('payment systems');
  });

  it('puts the main content first and what stands around it after, such as the place', () => {
    const text = visible(`<div>Engineer in Pune</div><main><h1>Engineer</h1><p>${LONG_TEXT}</p></main>`);

    expect(text.startsWith('Engineer\n')).toBe(true);
    expect(text.endsWith('Engineer in Pune')).toBe(true);
  });

  it('lists only the headings of the main content when that has the title', () => {
    const { content } = extractFromHtml(
      page('', '<div><h1>Your browser is too old</h1></div><main><h1>Engineer</h1><p>We need you.</p></main>'),
    );

    expect(content).toContain('Heading: Engineer');
    expect(content).not.toContain('Heading: Your browser is too old');
  });

  it('never returns markup or script content, and strips control characters', () => {
    const { content } = extractFromHtml(
      page('', `<main><h1>Dev\u0007 <img src=x onerror=alert(1)></h1><script>alert("x")</script><p>${LONG_TEXT}</p></main>`),
    );

    expect(content).toContain('Heading: Dev\n');
    expect(content).not.toContain('alert');
    expect(content.includes('<') || content.includes(String.fromCharCode(7))).toBe(false);
  });

  it('is empty for an app shell', () => {
    expect(extractFromHtml(page('', '<div id="root"></div><script>window.x=1</script>')).visibleText).toBe('');
  });
});

describe('the content for the language model', () => {
  it('lists the titles, the headings and the job data before the text', () => {
    const posting = { '@type': 'JobPosting', title: 'Backend Engineer', hiringOrganization: 'Acme', skills: ['Go', 'SQL'] };
    const { content } = extractFromHtml(
      page(
        `<meta property="og:title" content="Backend Engineer at Acme"><meta property="og:site_name" content="Acme Jobs">${jsonLd(posting)}`,
        '<main><h2>About the role</h2><h1>Backend Engineer</h1><p>We need you.</p></main>',
      ),
    );

    expect(lines(content)).toEqual([
      'Page title: Careers',
      'Page title: Backend Engineer at Acme',
      'Site: Acme Jobs',
      'Heading: Backend Engineer',
      'Heading: About the role',
      'Job data - title: Backend Engineer',
      'Job data - company: Acme',
      'Job data - skills: Go, SQL',
      '',
      'About the role',
      'Backend Engineer',
      'We need you.',
    ]);
  });

  it('leaves experience and salary out of the job data lines', () => {
    const posting = {
      '@type': 'JobPosting',
      title: 'Backend Engineer',
      experienceRequirements: { monthsOfExperience: 96 },
      baseSalary: { currency: 'INR', value: { value: 420000, unitText: 'YEAR' } },
    };

    const { content } = extractFromHtml(page(jsonLd(posting), '<main><h1>Backend Engineer</h1></main>'));

    expect(content).toContain('Job data - title: Backend Engineer');
    expect(content).not.toContain('Job data - experience:');
    expect(content).not.toContain('Job data - salary:');
  });

  it('does not repeat a title, and lists at most 10 headings', () => {
    const headings = Array.from({ length: 15 }, (_item, index) => `<h2>Part ${index}</h2>`).join('');
    const { content } = extractFromHtml(page('<meta property="og:title" content="Careers">', `${headings}<h1>Dev</h1><h2>Part 1</h2>`));

    expect(content.match(/^Page title:/gm)).toHaveLength(1);
    expect(content.match(/^Heading:/gm)).toHaveLength(10);
    expect(lines(content)[1]).toBe('Heading: Dev');
  });

  it('includes a description that only the job data has', () => {
    const data = { '@type': 'JobPosting', title: 'Engineer', description: '<p>Needs 3+ years of Go.</p>' };

    expect(extractFromHtml(page(jsonLd(data), '<main><h1>Engineer</h1></main>')).content).toContain('Needs 3+ years of Go.');
  });

  it('adds only the sentences of the job data that the page does not show', () => {
    const data = { '@type': 'JobPosting', title: 'Engineer', description: '<p>We build tools. Pay is good.</p><p>Go is a must.</p>' };
    const { content } = extractFromHtml(page(jsonLd(data), '<main><p>Go is a must.</p><p>Some more.</p><p>We build tools.</p></main>'));

    expect(content).toContain('Job data - description: Pay is good.\n\n');
    expect(content.split('We build tools.')).toHaveLength(2);
  });

  it('shows a description once when the page shows it too, even with other spacing', () => {
    const data = { '@type': 'JobPosting', title: 'Engineer', description: '<p>Needs 3+ years of Go.</p><p>And <b>SQL</b>.</p>' };
    const { content } = extractFromHtml(page(jsonLd(data), '<main><div>Needs 3+ years\nof Go. <p>And SQL.</p></div></main>'));

    expect(content.split('3+ years')).toHaveLength(2);
  });

  it('never exceeds the cap, and still shows both when the description and the text are long', () => {
    const data = { '@type': 'JobPosting', title: 'Engineer', description: 'word '.repeat(6000) };
    const { content, visibleText } = extractFromHtml(
      page(jsonLd(data), `<main><p>Location: Pune</p><p>${'other '.repeat(10_000)}</p></main>`),
    );

    expect(content.length).toBeLessThanOrEqual(MAX_PAGE_TEXT_CHARS);
    expect(visibleText.length).toBeLessThanOrEqual(MAX_PAGE_TEXT_CHARS);
    expect(content).toContain('word word');
    expect(content).toContain('Location: Pune');
  });

  it('is empty for an empty page and does not throw on text without tags', () => {
    expect(extractFromHtml('')).toEqual({ jobData: null, content: '', visibleText: '', visibleTextFirstLine: 1 });
    expect(extractFromHtml('plain text, no tags').visibleText).toBe('plain text, no tags');
  });
});

describe('looksLikeAccessBarrier', () => {
  const isBarrier = (html: string): boolean => looksLikeAccessBarrier(html, extractFromHtml(html));

  it.each([
    ['a reCAPTCHA widget', page('', '<div class="g-recaptcha" data-sitekey="k"></div>')],
    ['an hCaptcha script', page('<script src="https://js.hcaptcha.com/1/api.js"></script>')],
    ['a Cloudflare challenge page', '<html><head><title>Just a moment...</title></head><body></body></html>'],
    ['a long page with a challenge title', `<title>Just a moment...</title><p>${FULL_TEXT}</p>`],
    ['a short page with a password field', page('', '<form><input type="password" name="p"></form><p>Sign in</p>')],
  ])('flags %s', (_label, html) => {
    expect(isBarrier(html)).toBe(true);
  });

  it.each([
    ['a search box and newsletter form', `<main><h1>Engineer</h1><p>${LONG_TEXT}</p></main><form><input type="email"></form>`],
    ['a login field in its header', `<main><p>${FULL_TEXT}</p></main><form><input type="password"></form>`],
    ['a reCAPTCHA box in the apply form', `<main><p>${FULL_TEXT}</p><form><div class="g-recaptcha"></div></form></main>`],
    ['a Cloudflare script', `<p>${FULL_TEXT}</p><script src="/cdn-cgi/challenge-platform/scripts/main.js"></script>`],
  ])('does not flag a job page with %s', (_label, body) => {
    expect(isBarrier(page('', body))).toBe(false);
  });

  it('never flags a page that has job data', () => {
    const html = page(jsonLd({ '@type': 'JobPosting', title: 'Dev' }), '<div class="g-recaptcha"></div>');

    expect(isBarrier(html)).toBe(false);
  });
});
