import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createWebScanner } from './web-scanner'
import type { Scanner } from '../scanner'
import type { CollectedPost, ScanStats } from '../../types'

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function waitFor(check: () => boolean, timeout = 3000): Promise<void> {
  const start = Date.now()
  while (!check()) {
    if (Date.now() - start > timeout) throw new Error('waitFor timed out')
    await sleep(20)
  }
}

interface Call {
  posts: CollectedPost[]
  stats: ScanStats
  cardCount: number
}

interface Harness {
  scanner: Scanner
  calls: Call[]
  posts: () => CollectedPost[]
  stats: () => ScanStats
  cardCount: () => number
}

function startScanner(): Harness {
  const calls: Call[] = []
  const scanner = createWebScanner({
    root: document,
    onPosts: (posts, stats) => {
      calls.push({ posts, stats, cardCount: scanner.cardCount() })
    },
  })
  scanner.start()
  return {
    scanner,
    calls,
    posts: () => calls.flatMap((call) => call.posts),
    stats: () => {
      const last = calls[calls.length - 1]
      if (!last) throw new Error('scanner never reported')
      return last.stats
    },
    cardCount: () => calls[calls.length - 1]?.cardCount ?? 0,
  }
}

const pageUrl = (path: string) => `${window.location.origin}${path}`

function jsonLdJob(input: {
  title: string
  company?: string
  location?: string
  description: string
}): string {
  const job: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'JobPosting',
    title: input.title,
    description: input.description,
  }
  if (input.company) job.hiringOrganization = { '@type': 'Organization', name: input.company }
  if (input.location) job.jobLocation = { address: { addressLocality: input.location } }
  return `<script type="application/ld+json">${JSON.stringify(job)}</script>`
}

let scanners: Scanner[] = []

beforeEach(() => {
  document.head.innerHTML = ''
  document.body.innerHTML = ''
  document.title = ''
  window.history.replaceState({}, '', '/')
  scanners = []
})

afterEach(() => {
  for (const scanner of scanners) scanner.stop()
  document.body.innerHTML = ''
  document.head.innerHTML = ''
  vi.restoreAllMocks()
})

describe('createWebScanner', () => {
  it('collects jobs from a list page as cut-off cards and counts them', () => {
    window.history.replaceState({}, '', '/careers')
    document.body.innerHTML = `
      <nav><a href="/jobs/999999">Nav Job</a></nav>
      <main>
        <div class="card">
          <h3><a href="/jobs/123456">Platform Engineer</a></h3>
          <div class="company">Acme Cloud</div>
          <div class="location">Pune, India</div>
          <p>Own the billing platform end to end.</p>
        </div>
        <div class="card">
          <h3><a href="/jobs/654321?utm_source=board">Data Analyst</a></h3>
          <div class="company">Beta Labs</div>
          <div class="location">Remote</div>
          <p>Build reports for the finance team.</p>
        </div>
      </main>
      <footer><a href="/jobs/888888">Footer Job</a></footer>
    `
    const before = document.documentElement.outerHTML
    const harness = startScanner()
    scanners.push(harness.scanner)
    const posts = harness.posts()
    expect(posts).toHaveLength(2)
    expect(posts[0]).toMatchObject({
      key: `page:${pageUrl('/jobs/123456')}`,
      kind: 'JOB',
      url: pageUrl('/jobs/123456'),
      linkSource: 'element',
      title: 'Platform Engineer',
      company: 'Acme Cloud',
      location: 'Pune, India',
      cutOff: true,
      author: null,
      audience: 'UNKNOWN',
    })
    expect(posts[0]?.text).toContain('Own the billing platform end to end.')
    expect(posts[1]).toMatchObject({
      key: `page:${pageUrl('/jobs/654321')}`,
      title: 'Data Analyst',
      company: 'Beta Labs',
      location: 'Remote',
      cutOff: true,
    })
    expect(harness.stats()).toMatchObject({
      seen: 2,
      hiring: 0,
      jobs: 2,
      cutOff: 2,
      links: { element: 2, comment: 0, address: 0, 'page-data': 0, none: 0 },
      audience: { PUBLIC: 0, LIMITED: 0, UNKNOWN: 2 },
      grew: [],
    })
    expect(harness.cardCount()).toBe(2)
    expect(document.documentElement.outerHTML).toBe(before)
  })

  it("reads a job's own page from JSON-LD, using the description and full text", () => {
    window.history.replaceState({}, '', '/jobs/123456')
    document.body.innerHTML = `
      <main>
        <h1>Platform Engineer</h1>
        <p>Short visible summary.</p>
      </main>
      ${jsonLdJob({
        title: 'Platform Engineer',
        company: 'Acme Cloud',
        location: 'Pune',
        description:
          '<p>Own the billing platform end to end, from the API to the monthly invoices our customers receive.</p><ul><li>Write tests for every service</li></ul>',
      })}
    `
    const harness = startScanner()
    scanners.push(harness.scanner)
    const posts = harness.posts()
    expect(posts).toHaveLength(1)
    expect(posts[0]).toMatchObject({
      key: `page:${pageUrl('/jobs/123456')}`,
      kind: 'JOB',
      url: pageUrl('/jobs/123456'),
      linkSource: 'address',
      title: 'Platform Engineer',
      company: 'Acme Cloud',
      location: 'Pune',
      cutOff: false,
      author: null,
      audience: 'UNKNOWN',
    })
    expect(posts[0]?.text).toContain('Write tests for every service')
    expect(harness.stats()).toMatchObject({
      seen: 1,
      hiring: 0,
      jobs: 1,
      cutOff: 0,
      links: { element: 0, comment: 0, address: 1, 'page-data': 0, none: 0 },
      audience: { PUBLIC: 0, LIMITED: 0, UNKNOWN: 1 },
      grew: [],
    })
    expect(harness.cardCount()).toBe(1)
  })

  it('reads both the job page and the list on a split view', () => {
    window.history.replaceState({}, '', '/jobs/123456')
    document.body.innerHTML = `
      <main>
        <article>
          <h1>Opened Role</h1>
          <p>Open job details.</p>
        </article>
        <ul>
          <li><h3><a href="/jobs/222222">First List Engineer</a></h3><p>First card text.</p></li>
          <li><h3><a href="/jobs/333333">Second List Engineer</a></h3><p>Second card text.</p></li>
          <li><h3><a href="/jobs/123456">Opened Role</a></h3><p>Self link card.</p></li>
        </ul>
      </main>
      ${jsonLdJob({
        title: 'Opened Role',
        company: 'Acme Cloud',
        description:
          'Own the billing platform end to end, from the API to the monthly invoices our customers receive, and write tests for each part.',
      })}
    `
    const harness = startScanner()
    scanners.push(harness.scanner)
    const posts = harness.posts()
    expect(posts.map((post) => post.key).sort()).toEqual(
      [
        `page:${pageUrl('/jobs/123456')}`,
        `page:${pageUrl('/jobs/222222')}`,
        `page:${pageUrl('/jobs/333333')}`,
      ].sort(),
    )
    expect(posts.find((post) => post.key.endsWith('/123456'))?.linkSource).toBe('address')
    expect(posts.find((post) => post.key.endsWith('/222222'))).toMatchObject({
      linkSource: 'element',
      cutOff: true,
    })
    expect(harness.stats()).toMatchObject({ seen: 3, jobs: 3, cutOff: 2 })
    expect(harness.stats().links).toMatchObject({ element: 2, address: 1 })
    expect(harness.cardCount()).toBe(3)
  })

  it("replaces a card's text with the job page's longer text when the address opens the job", async () => {
    window.history.replaceState({}, '', '/careers')
    document.body.innerHTML = `
      <main>
        <div class="card">
          <h3><a href="/jobs/123456">Platform Engineer</a></h3>
          <p>Short card text.</p>
        </div>
      </main>
    `
    const harness = startScanner()
    scanners.push(harness.scanner)
    expect(harness.posts()).toHaveLength(1)
    const first = harness.posts()[0]
    expect(first).toMatchObject({ cutOff: true, linkSource: 'element' })
    const before = first?.text.length ?? 0

    window.history.replaceState({}, '', '/jobs/123456')
    document.body.innerHTML = `
      <main>
        <h1>Platform Engineer</h1>
        <p>Short page summary.</p>
      </main>
      ${jsonLdJob({
        title: 'Platform Engineer',
        company: 'Acme Cloud',
        description:
          'Own the billing platform end to end, from the API to the monthly invoices our customers receive.',
      })}
    `
    await waitFor(() => harness.posts().length === 2)
    const updated = harness.posts()[1]
    expect(updated).toMatchObject({
      key: `page:${pageUrl('/jobs/123456')}`,
      cutOff: false,
      linkSource: 'address',
      company: 'Acme Cloud',
    })
    expect(updated?.text).toContain('monthly invoices')
    const after = updated?.text.length ?? 0
    expect(after).toBeGreaterThan(before + 20)
    expect(harness.stats()).toMatchObject({ seen: 1, jobs: 1, cutOff: 1 })
    expect(harness.stats().grew).toEqual([{ before, after }])
  })

  it('emits again when company and location become known, but not for a small text growth', async () => {
    window.history.replaceState({}, '', '/careers')
    document.body.innerHTML = `
      <main>
        <div class="card">
          <h3><a href="/jobs/123456">Platform Engineer</a></h3>
          <p>Build billing services.</p>
        </div>
      </main>
    `
    const harness = startScanner()
    scanners.push(harness.scanner)
    expect(harness.posts()).toHaveLength(1)
    expect(harness.posts()[0]).toMatchObject({ company: null, location: null })
    const firstLength = harness.posts()[0]?.text.length ?? 0

    const card = document.querySelector('.card') as Element
    const company = document.createElement('span')
    company.className = 'company'
    company.textContent = 'Beta Labs'
    const location = document.createElement('span')
    location.className = 'location'
    location.textContent = 'Pune'
    card.append(' ', company, ' ', location)
    await waitFor(() => harness.posts().length === 2)
    const updated = harness.posts()[1]
    expect(updated).toMatchObject({
      key: `page:${pageUrl('/jobs/123456')}`,
      company: 'Beta Labs',
      location: 'Pune',
    })
    expect(updated?.text).toContain('Beta Labs')
    expect((updated?.text.length ?? 0) - firstLength).toBeLessThanOrEqual(20)
    expect(harness.stats().grew).toEqual([])
  })

  it('re-emits a post when its text grows by more than 20 characters, not for a small change', async () => {
    window.history.replaceState({}, '', '/careers')
    document.body.innerHTML = `
      <main>
        <div class="card">
          <h3><a href="/jobs/123456">Platform Engineer</a></h3>
          <p>Build billing services.</p>
        </div>
      </main>
    `
    const harness = startScanner()
    scanners.push(harness.scanner)
    expect(harness.posts()).toHaveLength(1)
    const firstLength = harness.posts()[0]?.text.length ?? 0
    const paragraph = document.querySelector('.card p') as Element
    paragraph.textContent = 'Build billing services. Own the invoicing pipeline end to end.'
    await waitFor(() => harness.posts().length === 2)
    const grown = harness.posts()[1]
    expect(grown?.key).toBe(`page:${pageUrl('/jobs/123456')}`)
    expect(grown?.text).toContain('invoicing pipeline')
    const after = grown?.text.length ?? 0
    expect(harness.stats().grew).toEqual([{ before: firstLength, after }])

    paragraph.textContent = `${paragraph.textContent ?? ''} More.`
    await sleep(700)
    expect(harness.posts()).toHaveLength(2)
  })

  it("keeps a job page's longer text when its card later appears on another page", async () => {
    window.history.replaceState({}, '', '/jobs/123456')
    const longDescription =
      'Own the billing platform end to end, from the API to the monthly invoices our customers receive, and write tests for each part.'
    document.body.innerHTML = `
      <main><h1>Platform Engineer</h1><p>Short header text.</p></main>
      ${jsonLdJob({ title: 'Platform Engineer', description: longDescription })}
    `
    const harness = startScanner()
    scanners.push(harness.scanner)
    expect(harness.posts()).toHaveLength(1)
    const pageText = harness.posts()[0]?.text ?? ''
    expect(pageText).toContain('monthly invoices')

    window.history.replaceState({}, '', '/careers')
    document.body.innerHTML = `
      <main>
        <div class="card">
          <h3><a href="/jobs/123456">Platform Engineer</a></h3>
          <div class="company">Beta Labs</div>
          <p>Short card text.</p>
        </div>
      </main>
    `
    await waitFor(() => harness.posts().length === 2)
    const updated = harness.posts()[1]
    expect(updated).toMatchObject({
      key: `page:${pageUrl('/jobs/123456')}`,
      cutOff: false,
      linkSource: 'address',
      company: 'Beta Labs',
    })
    expect(updated?.text).toBe(pageText)
    expect(harness.stats().jobs).toBe(1)
    expect(harness.stats().grew).toEqual([])
  })

  it('starts over when the address changes in a single-page app and keeps already emitted keys', async () => {
    window.history.replaceState({}, '', '/careers')
    document.body.innerHTML = `
      <main>
        <div class="card"><h3><a href="/jobs/111111">First Engineer</a></h3><p>First card.</p></div>
        <div class="card"><h3><a href="/jobs/222222">Second Engineer</a></h3><p>Second card.</p></div>
      </main>
    `
    const harness = startScanner()
    scanners.push(harness.scanner)
    expect(harness.posts()).toHaveLength(2)
    expect(harness.cardCount()).toBe(2)

    window.history.replaceState({}, '', '/jobs/333333')
    document.body.innerHTML = `
      <main><h1>Third Engineer</h1><p>Third page.</p></main>
      ${jsonLdJob({
        title: 'Third Engineer',
        description: 'Build the third service, test it thoroughly, and keep it running for our customers.',
      })}
    `
    await waitFor(() => harness.posts().length === 3)
    expect(harness.posts()[2]).toMatchObject({
      key: `page:${pageUrl('/jobs/333333')}`,
      title: 'Third Engineer',
    })
    expect(harness.stats().jobs).toBe(3)
    expect(harness.cardCount()).toBe(1)

    window.history.replaceState({}, '', '/about')
    document.body.innerHTML = '<main><h1>About us</h1><p>We build software.</p></main>'
    await waitFor(() => harness.cardCount() === 0)
    expect(harness.posts()).toHaveLength(3)
    expect(harness.stats().jobs).toBe(3)
  })

  it('waits 1.5s after the page stops changing before reading a careers page, and not again after another item was found', async () => {
    window.history.replaceState({}, '', '/careers')
    document.title = 'Careers at Acme Widgets'
    document.body.innerHTML = `
      <main>
        <p>We are hiring a backend engineer. Role: Backend Engineer. Send your CV to jobs@acme.test.</p>
      </main>
    `
    const harness = startScanner()
    scanners.push(harness.scanner)
    expect(harness.posts()).toHaveLength(0)

    await sleep(800)
    expect(harness.posts()).toHaveLength(0)
    const paragraph = document.querySelector('main p') as Element
    paragraph.textContent = `${paragraph.textContent ?? ''} Join us in Pune.`
    await sleep(1000)
    expect(harness.posts()).toHaveLength(0)

    await waitFor(() => harness.posts().length === 1, 2500)
    const page = harness.posts()[0]
    expect(page).toMatchObject({
      key: `page:${pageUrl('/careers')}`,
      kind: 'PAGE',
      url: pageUrl('/careers'),
      linkSource: 'address',
      cutOff: false,
      author: null,
      title: null,
      company: null,
      location: null,
      audience: 'UNKNOWN',
    })
    expect(page?.text).toContain('Join us in Pune.')
    expect(harness.stats()).toMatchObject({ seen: 1, hiring: 1, jobs: 0 })
    expect(harness.stats().links.address).toBe(1)
    expect(harness.cardCount()).toBe(1)

    document.body.insertAdjacentHTML(
      'beforeend',
      `<div class="card"><h3><a href="/jobs/123456">Backend Engineer</a></h3><p>Build our backend.</p></div>`,
    )
    paragraph.textContent = `${paragraph.textContent ?? ''} More details about our team and benefits for everyone.`
    await waitFor(() => harness.posts().some((post) => post.kind === 'JOB'))
    await sleep(1800)
    expect(harness.posts().filter((post) => post.kind === 'PAGE')).toHaveLength(1)
  })

  it('does not read a careers page when a job was found', async () => {
    window.history.replaceState({}, '', '/careers')
    document.title = 'Careers at Acme Widgets'
    document.body.innerHTML = `
      <main>
        <p>We are hiring a backend engineer. Role: Backend Engineer. Send your CV to jobs@acme.test.</p>
        <div class="card"><h3><a href="/jobs/123456">Backend Engineer</a></h3><p>Build our backend.</p></div>
      </main>
    `
    const harness = startScanner()
    scanners.push(harness.scanner)
    expect(harness.posts().some((post) => post.kind === 'JOB')).toBe(true)
    await sleep(1800)
    expect(harness.posts().some((post) => post.kind === 'PAGE')).toBe(false)
  })

  it('updates the current card count when cards leave the page without sending them again', async () => {
    window.history.replaceState({}, '', '/careers')
    document.body.innerHTML = `
      <main>
        <div class="card"><h3><a href="/jobs/111111">First Engineer</a></h3><p>First card.</p></div>
        <div class="card"><h3><a href="/jobs/222222">Second Engineer</a></h3><p>Second card.</p></div>
      </main>
    `
    const harness = startScanner()
    scanners.push(harness.scanner)
    expect(harness.cardCount()).toBe(2)
    expect(harness.posts()).toHaveLength(2)
    const second = document.querySelectorAll('.card')[1]
    second?.remove()
    await waitFor(() => harness.cardCount() === 1)
    expect(harness.posts()).toHaveLength(2)
  })

  it('stops all work when stopped, and starting twice changes nothing', async () => {
    window.history.replaceState({}, '', '/careers')
    document.body.innerHTML = `
      <main>
        <div class="card"><h3><a href="/jobs/111111">First Engineer</a></h3><p>First card.</p></div>
      </main>
    `
    const harness = startScanner()
    harness.scanner.start()
    expect(harness.posts()).toHaveLength(1)
    expect(harness.calls).toHaveLength(1)

    harness.scanner.stop()
    harness.scanner.stop()
    document.body.insertAdjacentHTML(
      'beforeend',
      `<div class="card"><h3><a href="/jobs/222222">Second Engineer</a></h3><p>Second card.</p></div>`,
    )
    await sleep(700)
    expect(harness.posts()).toHaveLength(1)
  })

  it('stays cheap on a page with 5,000 links and does not re-read an unchanged card', async () => {
    window.history.replaceState({}, '', '/careers')
    const cards = Array.from({ length: 1000 }, (_, index) => {
      const id = String(100000 + index)
      return `<div class="card"><h3><a href="/jobs/${id}">Software Engineer ${index}</a></h3><p>Build billing services for team ${index}.</p></div>`
    }).join('')
    const extraLinks = Array.from(
      { length: 4000 },
      (_, index) => `<a href="/about-${index}">About ${index}</a>`,
    ).join('')
    document.body.innerHTML = `<main>${cards}<div class="links">${extraLinks}</div></main>`

    const startedAt = performance.now()
    const harness = startScanner()
    scanners.push(harness.scanner)
    const initialMs = performance.now() - startedAt
    expect(harness.posts()).toHaveLength(1000)

    const unchangedCard = document.querySelector('.card') as Element
    const untouched = vi.spyOn(unchangedCard, 'firstChild', 'get')
    const extra = document.createElement('div')
    extra.innerHTML = `<div class="card"><h3><a href="/jobs/999999">QA Engineer</a></h3><p>Last card.</p></div>`
    document.querySelector('main')?.append(extra)
    await waitFor(() => harness.posts().length === 1001, 4000)
    const updateMs = performance.now() - startedAt - initialMs
    expect(untouched).not.toHaveBeenCalled()
    expect(initialMs + updateMs).toBeLessThan(5000)
  })
})
