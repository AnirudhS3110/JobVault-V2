import { beforeEach, describe, expect, it } from 'vitest'
import { readJobPage } from './job-page'

const setPage = (html: string, title = '') => {
  document.head.innerHTML = title ? `<title>${title}</title>` : ''
  document.body.innerHTML = html
}

beforeEach(() => {
  document.head.innerHTML = ''
  document.body.innerHTML = ''
  document.title = ''
})

describe('readJobPage', () => {
  it('reads a single JobPosting JSON-LD with company, location and a longer HTML description', () => {
    const longDescription =
      '<p>Build the billing platform end to end.</p><ul><li>Own the monthly invoices service</li><li>Write tests for every API</li></ul><script>window.__jobvaultPwned = true</script>'
    const json = JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'JobPosting',
      title: 'Senior Platform Engineer',
      hiringOrganization: { '@type': 'Organization', name: 'Acme Widgets' },
      jobLocation: {
        '@type': 'Place',
        address: {
          '@type': 'PostalAddress',
          addressLocality: 'Pune',
          addressRegion: 'Maharashtra',
          addressCountry: 'India',
        },
      },
      description: longDescription,
    }).replace(/<\//g, '<\\/')
    setPage(`
      <main>
        <h1>Senior Platform Engineer</h1>
        <p>Short summary about the role.</p>
      </main>
      <script type="application/ld+json">${json}</script>
    `)
    const before = document.documentElement.outerHTML
    const page = readJobPage(document, new URL('https://acme-widgets.test/careers/senior-platform-engineer/?utm_source=x'))
    expect(page).not.toBeNull()
    expect(page).toMatchObject({
      address: 'https://acme-widgets.test/careers/senior-platform-engineer/',
      title: 'Senior Platform Engineer',
      company: 'Acme Widgets',
      location: 'Pune, Maharashtra, India',
    })
    expect(page?.text).toContain('Short summary about the role.')
    expect(page?.text).toContain('Build the billing platform end to end.')
    expect(page?.text).toContain('Own the monthly invoices service')
    expect(page?.text).not.toContain('window.__jobvaultPwned')
    expect((window as { __jobvaultPwned?: unknown }).__jobvaultPwned).toBeUndefined()
    expect(document.documentElement.outerHTML).toBe(before)
  })

  it('finds JobPostings in arrays, @graph and mainEntity, ignoring broken JSON', () => {
    setPage(`
      <main>
        <h1>QA Engineer</h1>
        <p>Responsibilities: test the checkout flow. Requirements: two years of experience.</p>
      </main>
      <script type="application/ld+json">{ broken json</script>
      <script type="application/ld+json">
        {
          "@graph": [
            { "@type": "WebPage", "mainEntity": {
              "@type": "JobPosting",
              "title": "QA Engineer",
              "hiringOrganization": { "name": "Gamma Works" },
              "jobLocationType": "TELECOMMUTE",
              "description": "Test the checkout flow and write clear bug reports."
            } },
            { "@type": "Organization", "name": "Gamma Works" }
          ]
        }
      </script>
    `)
    const page = readJobPage(document, new URL('https://acme-widgets.test/jobs/qa-engineer-role/'))
    expect(page).toMatchObject({
      title: 'QA Engineer',
      company: 'Gamma Works',
      location: 'Remote',
    })
    expect(page?.text).toContain('Responsibilities: test the checkout flow.')
    expect(page?.text).not.toContain('write clear bug reports')
  })

  it('picks the one JobPosting whose title matches the h1 or document title, otherwise not a job page', () => {
    const posting = (title: string) => ({
      '@type': 'JobPosting',
      title,
      description: 'Some role description.',
    })
    setPage(
      `<main><h1>Data Analyst</h1><p>Build reports for the finance team.</p></main>
      <script type="application/ld+json">${JSON.stringify([
        posting('QA Engineer'),
        posting('Data Analyst'),
      ])}</script>`,
    )
    expect(readJobPage(document, new URL('https://acme-widgets.test/jobs/12345'))).toMatchObject({
      title: 'Data Analyst',
    })

    setPage(
      `<main><h1>Open application</h1><p>Build reports for the finance team.</p></main>
      <script type="application/ld+json">${JSON.stringify([
        posting('QA Engineer'),
        posting('Data Analyst'),
      ])}</script>`,
      'Data Analyst - Acme Careers',
    )
    expect(readJobPage(document, new URL('https://acme-widgets.test/jobs/12345'))).toMatchObject({
      title: 'Data Analyst',
    })

    setPage(
      `<main><h1>Careers at Acme</h1><p>We have several open roles.</p></main>
      <script type="application/ld+json">${JSON.stringify([
        posting('QA Engineer'),
        posting('Data Analyst'),
      ])}</script>`,
      'Careers at Acme',
    )
    expect(readJobPage(document, new URL('https://acme-widgets.test/jobs/12345'))).toBeNull()
  })

  it('still reads a JobPosting JSON-LD when the address is not a job address', () => {
    setPage(`
      <head><meta property="og:site_name" content="Acme Widgets"></head>
      <main><h1>Support Specialist</h1><p>Help customers with orders.</p></main>
      <script type="application/ld+json">
        {
          "@type": "JobPosting",
          "title": "Support Specialist",
          "jobLocation": {
            "address": { "addressLocality": "Pune", "addressCountry": { "name": "India" } }
          },
          "description": "Help customers with orders and deliveries."
        }
      </script>
    `)
    // <head> content in setPage lands in body; move the meta into the real head.
    const meta = document.body.querySelector('meta')
    if (meta) document.head.append(meta)
    const page = readJobPage(document, new URL('https://acme-widgets.test/pages/join-us?utm_source=x'))
    expect(page).toMatchObject({
      address: 'https://acme-widgets.test/pages/join-us',
      title: 'Support Specialist',
      company: 'Acme Widgets',
      location: 'Pune, India',
    })
  })

  it('uses the h1 as title when the JobPosting has no title, and falls back to og:site_name for company', () => {
    setPage(`
      <meta property="og:site_name" content="Acme Widgets">
      <main><h1>Product Designer</h1><p>Design clear interfaces for our users.</p></main>
      <script type="application/ld+json">
        { "@type": "JobPosting", "description": "Design clear interfaces for our users and test them." }
      </script>
    `)
    expect(readJobPage(document, new URL('https://acme-widgets.test/jobs/12345'))).toMatchObject({
      title: 'Product Designer',
      company: 'Acme Widgets',
      location: null,
    })
  })

  it('reads a job page without JSON-LD from its job-like address, h1 and job words', () => {
    setPage(`
      <meta property="og:site_name" content="Acme Widgets">
      <nav><a href="/about">About</a></nav>
      <main>
        <h1>Data Analyst</h1>
        <p>Responsibilities: build reports for the finance team.</p>
        <p>Requirements: two years of experience with spreadsheets.</p>
        <section><h2>Similar jobs</h2><p>Other Engineer at Beta Labs. Apply now.</p></section>
      </main>
      <div id="cookie-banner">We use cookies.</div>
    `)
    const page = readJobPage(document, new URL('https://acme-widgets.test/careers/data-analyst-position/'))
    expect(page).toMatchObject({
      address: 'https://acme-widgets.test/careers/data-analyst-position/',
      title: 'Data Analyst',
      company: 'Acme Widgets',
      location: null,
    })
    expect(page?.text).toContain('Responsibilities: build reports')
    expect(page?.text).not.toContain('We use cookies')
    expect(page?.text).not.toContain('Similar jobs')
  })

  it('reads a Naukri job page and drops its tracking query', () => {
    setPage(`
      <main>
        <h1>Software Engineer</h1>
        <section><h2>Job description</h2><p>Responsibilities: build billing services.</p></section>
      </main>
      <script type="application/ld+json">
        ${JSON.stringify({
          '@context': 'https://schema.org',
          '@type': 'JobPosting',
          title: 'Software Engineer',
          hiringOrganization: { '@type': 'Organization', name: 'Acme Cloud' },
          jobLocation: { address: { addressLocality: 'Pune', addressCountry: 'India' } },
          description:
            '<p>Build billing services for our customers. Requirements: two years of experience with TypeScript and testing.</p>',
        })}
      </script>
    `)
    const page = readJobPage(
      document,
      new URL('https://www.naukri.com/job-listings-software-engineer-acme-pune-123456789?src=jobsearch&sid=1'),
    )
    expect(page).toMatchObject({
      address: 'https://www.naukri.com/job-listings-software-engineer-acme-pune-123456789',
      title: 'Software Engineer',
      company: 'Acme Cloud',
      location: 'Pune, India',
    })
    expect(page?.text).toContain('two years of experience')
  })

  it('does not call a page without a job-like address and without JSON-LD a job page', () => {
    setPage(`
      <main><h1>About our team</h1><p>We are hiring across teams. Apply now, requirements and experience count.</p></main>
    `)
    expect(readJobPage(document, new URL('https://acme-widgets.test/about/team'))).toBeNull()
  })

  it('treats a job-like address that lists 3+ other jobs and has no job words of its own as a list, not a job page', () => {
    const cards = [
      ['software-engineer-role', 'Software Engineer'],
      ['qa-engineer-role', 'QA Engineer'],
      ['product-designer-role', 'Product Designer'],
    ]
      .map(
        ([slug, title]) => `
          <article>
            <h2><a href="/careers/${slug}/">${title}</a></h2>
            <p>Requirements: experience in the field. Apply now.</p>
          </article>`,
      )
      .join('')
    setPage(`<main><h1>Open Positions</h1><p>Explore our teams.</p>${cards}</main>`)
    expect(readJobPage(document, new URL('https://acme-widgets.test/careers/open-positions-2026/'))).toBeNull()

    setPage(`
      <main>
        <article>
          <h1>Platform Engineer</h1>
          <p>Responsibilities: own the billing service and its tests.</p>
          <p>Requirements: three years of experience with TypeScript.</p>
        </article>
        ${cards}
      </main>
    `)
    expect(
      readJobPage(document, new URL('https://acme-widgets.test/careers/platform-engineer-role/')),
    ).toMatchObject({ title: 'Platform Engineer' })
  })

  it('reads a two-word address when the heading names a role, and not otherwise', () => {
    const url = new URL('https://acme.test/careers/product-designer')
    setPage('<main><h1>Product Designer</h1><p>Requirements: 3 years of experience.</p></main>')
    expect(readJobPage(document, url)).toMatchObject({ title: 'Product Designer', address: url.href })
    setPage('<main><h1>Design at Acme</h1><p>We value experience. Apply today.</p></main>')
    expect(readJobPage(document, url)).toBeNull()
  })
})
