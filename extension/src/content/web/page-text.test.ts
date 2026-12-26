import { beforeEach, describe, expect, it } from 'vitest'
import { readMainText } from './page-text'

beforeEach(() => {
  document.body.innerHTML = ''
  document.head.innerHTML = ''
})

describe('readMainText', () => {
  it('reads main content without page chrome, dialogs, cookie banners and similar jobs', () => {
    document.body.innerHTML = `
      <header>Site header and sign in</header>
      <nav>Jobs About Contact</nav>
      <main>
        <article>
          <h1>Platform Engineer</h1>
          <p>Build the billing services our customers use every day.</p>
          <aside>Related links</aside>
          <section>
            <h2>Similar jobs</h2>
            <ul><li>Other Engineer at Beta Labs</li></ul>
          </section>
        </article>
        <div id="cookie-banner">We use cookies to improve this site.</div>
        <div role="dialog">Subscribe to our newsletter</div>
      </main>
      <footer>Copyright Acme</footer>
    `
    const before = document.documentElement.outerHTML
    const text = readMainText(document)
    expect(text).toContain('Platform Engineer')
    expect(text).toContain('Build the billing services our customers use every day.')
    for (const excluded of [
      'Site header',
      'Jobs About',
      'Related links',
      'Similar jobs',
      'Other Engineer',
      'We use cookies',
      'Subscribe to our newsletter',
      'Copyright Acme',
    ]) {
      expect(text, excluded).not.toContain(excluded)
    }
    expect(document.documentElement.outerHTML).toBe(before)
  })

  it('uses [role=main] or an article when there is no main element', () => {
    document.body.innerHTML = `
      <nav>Navigation</nav>
      <div role="main"><p>First main text</p></div>
      <article><p>Article text</p></article>
    `
    expect(readMainText(document)).toBe('First main text')

    document.body.innerHTML = `
      <nav>Navigation</nav>
      <article><h2>Role</h2><p>Article text</p></article>
      <footer>Footer</footer>
    `
    expect(readMainText(document)).toBe('Role\n\nArticle text')
  })

  it('falls back to the body and skips sections whose headings advertise other jobs', () => {
    document.body.innerHTML = `
      <header>Top bar</header>
      <div>
        <h1>Data Analyst</h1>
        <p>Work with the finance team.</p>
        <div class="more-jobs-box">More jobs for you</div>
        <section>
          <h3>Recommended Jobs</h3>
          <p>Data Analyst at Beta Labs</p>
        </section>
        <section>
          <h3>Related jobs</h3>
          <p>Business Analyst at Gamma</p>
        </section>
        <section>
          <h3>More jobs</h3>
          <p>Reporting Analyst at Delta</p>
        </section>
      </div>
      <div class="cookie-consent">Accept cookies</div>
      <aside role="complementary">Side note</aside>
      <footer>Footer text</footer>
    `
    const text = readMainText(document)
    expect(text).toBe('Data Analyst\n\nWork with the finance team.')
  })

  it('keeps the job text when only a nested section lists similar jobs', () => {
    document.body.innerHTML = `
      <main>
        <section>
          <h1>Platform Engineer</h1>
          <p>Build the billing services our customers use every day.</p>
          <section>
            <h2>Similar jobs</h2>
            <p>Other Engineer at Beta Labs</p>
          </section>
          <div class="related-jobs-box"><h2>Related jobs</h2><p>Data Analyst at Gamma</p></div>
        </section>
      </main>
    `
    const text = readMainText(document)
    expect(text).toContain('Platform Engineer')
    expect(text).toContain('Build the billing services')
    expect(text).not.toContain('Similar jobs')
    expect(text).not.toContain('Other Engineer')
    expect(text).not.toContain('Related jobs')
    expect(text).not.toContain('Data Analyst at Gamma')
  })

  it('reads an element root, skipping its own navigation and footer parts', () => {
    const host = document.createElement('div')
    host.innerHTML = `
      <nav>Inside nav</nav>
      <h1>Designer</h1>
      <p>Design clear interfaces.</p>
      <footer>Inside footer</footer>
    `
    expect(readMainText(host)).toBe('Designer\n\nDesign clear interfaces.')
  })

  it('keeps a header that holds the heading of the page', () => {
    document.body.innerHTML = `
      <header>Site header</header>
      <header><h1>Platform Engineer</h1><p>Acme, Pune</p></header>
      <p>Build the billing services.</p>`
    const text = readMainText(document)
    expect(text).toContain('Acme, Pune')
    expect(text).not.toContain('Site header')
  })

  it('leaves out the application form, but not a form around the whole page', () => {
    const job = `<h1>Platform Engineer</h1><p>${'Build the billing services. '.repeat(10)}</p>`
    document.body.innerHTML = `<main>${job}<form><label>Veteran status</label> Select...</form></main>`
    expect(readMainText(document)).not.toContain('Veteran status')
    document.body.innerHTML = `<form><main>${job}</main></form>`
    expect(readMainText(document)).toContain('Build the billing services.')
  })
})
