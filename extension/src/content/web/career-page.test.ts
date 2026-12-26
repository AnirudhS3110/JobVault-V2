import { beforeEach, describe, expect, it } from 'vitest'
import { readCareerPage } from './career-page'

beforeEach(() => {
  document.head.innerHTML = ''
  document.body.innerHTML = ''
  document.title = ''
})

describe('readCareerPage', () => {
  it('reads a careers page whose text describes its jobs, without page chrome', () => {
    document.title = 'Careers at Acme Widgets'
    document.body.innerHTML = `
      <nav>Home About Careers</nav>
      <main>
        <h1>Life at Acme</h1>
        <p>We are hiring across our Pune office. Send your CV to careers@acme.test. Roles include Software Engineer and Data Analyst.</p>
        <div id="cookie-banner">We use cookies.</div>
      </main>
      <footer>Copyright Acme</footer>
    `
    const page = readCareerPage(document, new URL('https://acme-widgets.test/careers?utm_source=linkedin'))
    expect(page).toMatchObject({ address: 'https://acme-widgets.test/careers' })
    expect(page?.text).toContain('We are hiring across our Pune office.')
    expect(page?.text).not.toContain('We use cookies')
    expect(page?.text).not.toContain('Copyright Acme')
    expect(page?.text).not.toContain('Home About Careers')
  })

  it('accepts a page when the title or h1 is about careers even if the address is not', () => {
    document.title = 'Jobs at Acme Widgets'
    document.body.innerHTML = `
      <main><h1>A note from our founder</h1><p>We are hiring a designer. Role: Designer. Requirements: three years of experience. Apply here: https://acme.test/apply-now</p></main>
    `
    expect(readCareerPage(document, new URL('https://acme-widgets.test/company'))).toMatchObject({
      address: 'https://acme-widgets.test/company',
    })

    document.title = 'Acme Widgets'
    document.body.innerHTML = `
      <main><h1>Work with us</h1><p>We are hiring a writer. Role: Content Writer. Send your CV to jobs@acme.test.</p></main>
    `
    expect(readCareerPage(document, new URL('https://acme-widgets.test/join'))).toMatchObject({
      address: 'https://acme-widgets.test/join',
    })
  })

  it('uses a careers address even when the title and h1 do not mention careers', () => {
    document.title = 'Acme Widgets'
    document.body.innerHTML = `
      <main><h1>Our team</h1><p>We are hiring a backend engineer. Role: Backend Engineer. Requirements: two years of experience. Send your CV to jobs@acme.test.</p></main>
    `
    expect(readCareerPage(document, new URL('https://acme-widgets.test/careers/open-roles'))).not.toBeNull()
  })

  it('refuses a page that is not about careers or does not offer a job', () => {
    document.title = 'Our year'
    document.body.innerHTML = `
      <main><h1>A note from the CEO</h1><p>We are hiring engineers. Role: Engineer. Send your CV to jobs@acme.test.</p></main>
    `
    expect(readCareerPage(document, new URL('https://acme-widgets.test/blog/2026-notes'))).toBeNull()

    document.title = 'Careers at Acme Widgets'
    document.body.innerHTML = `
      <main><h1>Careers</h1><p>We value curiosity and craftsmanship in everything we build.</p></main>
    `
    expect(readCareerPage(document, new URL('https://acme-widgets.test/careers'))).toBeNull()
  })
})
