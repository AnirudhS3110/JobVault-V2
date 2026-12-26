import { beforeEach, describe, expect, it } from 'vitest'
import { readJobList } from './job-list'

const setBody = (html: string) => {
  document.body.innerHTML = html
}

beforeEach(() => {
  document.body.innerHTML = ''
})

describe('readJobList', () => {
  it('reads Naukri search results with company and location, skipping nav and footer links', () => {
    setBody(`
      <nav><a href="/job-listings-nav-role-111111111">Navigation Job</a></nav>
      <main>
        <div class="srp-jobtuple-wrapper">
          <h2 class="title"><a href="/job-listings-software-engineer-acme-pune-123456789?src=jobsearch&sid=1">Software Engineer</a></h2>
          <div class="comp-name">Acme Cloud</div>
          <div class="locWdth">Pune, India</div>
          <div class="job-desc">Build billing services for our customers.</div>
        </div>
        <div class="srp-jobtuple-wrapper">
          <h2 class="title"><a href="/job-listings-data-analyst-beta-remote-987654321?utm_source=board">Data Analyst</a></h2>
          <div class="comp-name">Beta Labs</div>
          <div class="locWdth">Remote</div>
          <div class="job-desc">Build reports for the finance team.</div>
        </div>
      </main>
      <footer><a href="/job-listings-footer-role-555555555">Footer Job</a></footer>
    `)
    const entries = readJobList(document, new URL('https://www.naukri.com/it-software-jobs-in-pune'))
    expect(entries).toHaveLength(2)
    expect(entries[0]).toMatchObject({
      address: 'https://www.naukri.com/job-listings-software-engineer-acme-pune-123456789',
      title: 'Software Engineer',
      company: 'Acme Cloud',
      location: 'Pune, India',
    })
    expect(entries[0]?.text).toContain('Build billing services for our customers.')
    expect(entries[1]).toMatchObject({
      address: 'https://www.naukri.com/job-listings-data-analyst-beta-remote-987654321',
      title: 'Data Analyst',
      company: 'Beta Labs',
      location: 'Remote',
    })
  })

  it('reads Indeed results and turns jk links into viewjob addresses', () => {
    setBody(`
      <main>
        <ul>
          <li class="result">
            <h2><a href="/viewjob?jk=abc123def&from=serp&vjs=3">Data Analyst</a></h2>
            <span class="companyName">Beta Labs</span>
            <div data-testid="text-location">Remote</div>
            <p>Analyse product numbers.</p>
          </li>
          <li class="result">
            <h2><a href="https://www.indeed.com/rc/clk?jk=xyz987654&bb=123">QA Engineer</a></h2>
            <span class="companyName">Gamma Works</span>
            <div data-testid="text-location">Pune</div>
            <p>Test the checkout flow.</p>
          </li>
        </ul>
      </main>
    `)
    const entries = readJobList(document, new URL('https://www.indeed.com/jobs?q=engineer&l=Pune'))
    expect(entries).toHaveLength(2)
    expect(entries[0]).toMatchObject({
      address: 'https://www.indeed.com/viewjob?jk=abc123def',
      title: 'Data Analyst',
      company: 'Beta Labs',
      location: 'Remote',
    })
    expect(entries[1]).toMatchObject({
      address: 'https://www.indeed.com/viewjob?jk=xyz987654',
      title: 'QA Engineer',
      company: 'Gamma Works',
      location: 'Pune',
    })
  })

  it('reads a Greenhouse board and a Lever listing', () => {
    setBody(`
      <main>
        <div class="job-post">
          <h3><a href="/acme/jobs/1234567?gh_jid=1234567">Senior Backend Engineer</a></h3>
          <div class="location">Remote - India</div>
        </div>
        <div class="job-post">
          <h3><a href="/acme/jobs/7654321">Product Designer</a></h3>
          <div class="location">Bengaluru</div>
        </div>
        <div class="lever">
          <a href="https://jobs.lever.co/acme/0f8fad5b-d9cb-469f-a165-70867728950e">Site Reliability Engineer</a>
        </div>
      </main>
    `)
    const entries = readJobList(document, new URL('https://boards.greenhouse.io/acme'))
    expect(entries.map((entry) => entry.address)).toEqual([
      'https://boards.greenhouse.io/acme/jobs/1234567?gh_jid=1234567',
      'https://boards.greenhouse.io/acme/jobs/7654321',
      'https://jobs.lever.co/acme/0f8fad5b-d9cb-469f-a165-70867728950e',
    ])
    expect(entries[0]?.title).toBe('Senior Backend Engineer')
    expect(entries[0]?.location).toBe('Remote - India')
    expect(entries[2]?.title).toBe('Site Reliability Engineer')
  })

  it('reads a WordPress company career page and requires a role word for slug-only matches', () => {
    setBody(`
      <main>
        <article class="career-card">
          <h2><a href="/careers/senior-platform-engineer/">Senior Platform Engineer</a></h2>
          <p>Join our platform team in Pune.</p>
        </article>
        <article class="career-card">
          <h2><a href="/careers/data-analyst-position/">Data Analyst</a></h2>
          <p>Help our finance team.</p>
        </article>
        <article class="career-card">
          <h2><a href="/careers/our-culture-and-values/">Our culture</a></h2>
          <p>How we work together.</p>
        </article>
      </main>
    `)
    const entries = readJobList(document, new URL('https://acme-widgets.test/careers/'))
    expect(entries.map((entry) => entry.title)).toEqual(['Senior Platform Engineer', 'Data Analyst'])
    expect(entries[0]?.text).toContain('Join our platform team in Pune.')
  })

  it('accepts a slug-only general match when two sibling links have the same address shape', () => {
    setBody(`
      <main>
        <ul>
          <li><a href="/careers/territory-partner-north-region">Territory Partner</a></li>
          <li><a href="/careers/territory-partner-south-region">Territory Partner</a></li>
        </ul>
      </main>
    `)
    expect(readJobList(document, new URL('https://acme-widgets.test/careers'))).toHaveLength(2)

    setBody(`
      <main>
        <ul>
          <li><a href="/careers/territory-partner-north-region">Territory Partner</a></li>
        </ul>
      </main>
    `)
    expect(readJobList(document, new URL('https://acme-widgets.test/careers'))).toHaveLength(0)
  })

  it('skips the current page and groups duplicate links by address', () => {
    setBody(`
      <main>
        <div class="card">
          <h3><a href="/jobs/12345?utm_source=x">Platform Engineer</a></h3>
          <p>Own the billing platform.</p>
          <a href="/jobs/12345">Platform Engineer</a>
        </div>
        <div class="card">
          <h3><a href="/jobs/67890">Data Analyst</a></h3>
          <p>Build reports.</p>
        </div>
      </main>
    `)
    const entries = readJobList(document, new URL('https://acme-widgets.test/jobs/12345'))
    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({ address: 'https://acme-widgets.test/jobs/67890', title: 'Data Analyst' })
  })

  it('rejects Apply, Read more, View job, pure numbers and very short or long titles, and tries other candidates', () => {
    setBody(`
      <main>
        <div class="card">
          <h3>Apply now</h3>
          <a href="/jobs/10001" aria-label="View job">Read more</a>
        </div>
        <div class="card">
          <h3>Apply now</h3>
          <a href="/jobs/10002" aria-label="Senior QA Engineer">Read more</a>
        </div>
        <div class="card">
          <h3>2026</h3>
          <a href="/jobs/10003" title="Staff Data Engineer">Details</a>
        </div>
        <div class="card">
          <h3>QA</h3>
          <a href="/jobs/10004" aria-label="QA Lead">Save</a>
        </div>
        <div class="card">
          <h3>${'Very long job title '.repeat(12)}</h3>
          <a href="/jobs/10005">Apply</a>
        </div>
        <div class="card">
          <h3>Staff Engineer</h3>
          <a href="/jobs/10006" aria-label="Something else">Share</a>
        </div>
      </main>
    `)
    const entries = readJobList(document, new URL('https://acme-widgets.test/careers'))
    expect(entries.map((entry) => [entry.address, entry.title])).toEqual([
      ['https://acme-widgets.test/jobs/10002', 'Senior QA Engineer'],
      ['https://acme-widgets.test/jobs/10003', 'Staff Data Engineer'],
      ['https://acme-widgets.test/jobs/10004', 'QA Lead'],
      ['https://acme-widgets.test/jobs/10006', 'Staff Engineer'],
    ])
  })

  it('stops the card at a different job link, at list containers, and at 1,500 characters', () => {
    setBody(`
      <main>
        <div class="pair">
          <div class="inner-card">
            <h3><a href="/jobs/20001">First Engineer</a></h3>
            <p>First card text.</p>
          </div>
          <div class="inner-card">
            <h3><a href="/jobs/20002">Second Engineer</a></h3>
            <p>Second card text.</p>
          </div>
        </div>
        <div class="huge">
          <p>${'Filler text that is not part of the card. '.repeat(60)}</p>
          <div class="small-card">
            <h3><a href="/jobs/20003">Third Engineer</a></h3>
            <p>Third card text.</p>
          </div>
        </div>
      </main>
    `)
    const entries = readJobList(document, new URL('https://acme-widgets.test/careers'))
    const first = entries.find((entry) => entry.title === 'First Engineer')
    const third = entries.find((entry) => entry.title === 'Third Engineer')
    expect(first?.text).toContain('First card text.')
    expect(first?.text).not.toContain('Second card text.')
    expect(third?.text).toContain('Third card text.')
    expect(third?.text).not.toContain('Filler text')
  })

  it('reads company and location only from clear class, data or itemprop markers', () => {
    setBody(`
      <main>
        <div class="job">
          <h3><a href="/jobs/30001">Data Analyst</a></h3>
          <div itemprop="hiringOrganization"><span itemprop="name">Beta Labs</span></div>
          <div class="job-location"><p>Location</p><p>Pune, India</p></div>
          <div class="block">Unmarked text</div>
        </div>
        <div class="job">
          <h3><a href="/jobs/30002">Platform Engineer</a></h3>
          <span data-company="Acme Cloud">Acme Cloud</span>
          <span data-testid="job-location">Remote</span>
        </div>
        <div class="job">
          <h3><a href="/jobs/30003">QA Engineer</a></h3>
          <p>Pune</p>
        </div>
      </main>
    `)
    const entries = readJobList(document, new URL('https://acme-widgets.test/careers'))
    expect(entries[0]).toMatchObject({ title: 'Data Analyst', company: 'Beta Labs', location: 'Pune, India' })
    expect(entries[1]).toMatchObject({ title: 'Platform Engineer', company: 'Acme Cloud', location: 'Remote' })
    expect(entries[2]).toMatchObject({ title: 'QA Engineer', company: null, location: null })
  })

  it('takes a two-word address only when the title names a role', () => {
    setBody(`
      <main>
        <div><h3><a href="/careers/product-designer">Product Designer</a></h3><p>Remote</p></div>
        <div><h3><a href="/careers/our-culture">Our culture</a></h3><p>How we work</p></div>
        <div><h3><a href="/careers/sales-marketing">Sales and Marketing</a></h3><p>4 open roles</p></div>
      </main>
    `)
    const entries = readJobList(document, new URL('https://acme-widgets.test/careers'))
    expect(entries.map((entry) => entry.address)).toEqual(['https://acme-widgets.test/careers/product-designer'])
  })

  it('names a job after its own link, not after the heading of its section', () => {
    setBody(`
      <section><h2>Similar jobs</h2><div><a href="/jobs/30001">PHP Developer</a><p>Delhi</p></div></section>
      <section><div><h3>QA Engineer</h3><p>Pune</p><a href="/jobs/30002">View details</a></div></section>
    `)
    const titles = readJobList(document, new URL('https://acme-widgets.test/careers')).map((entry) => entry.title)
    expect(titles).toEqual(['PHP Developer', 'QA Engineer'])
  })

  it('takes the title from the first line of a link around a whole row, and leaves out lists of jobs', () => {
    setBody(`
      <main>
        <div><a href="/jobs/40001"><p>New</p><p>Support Engineer</p><p>Bangalore, India</p></a></div>
        <div><a href="/jobs/40002"><p>IT Engineer<span>New</span></p></a></div>
        <div><a href="/jobs/role/product-manager">Product Manager Jobs</a></div>
        <div><a href="/jobs/role/software-engineer/new-york-city">Software Engineer Jobs in New York</a></div>
        <div><a href="/careers/how-to-find-a-recruiter">How to find a recruiter</a></div>
      </main>
    `)
    const titles = readJobList(document, new URL('https://acme-widgets.test/careers')).map((entry) => entry.title)
    expect(titles).toEqual(['Support Engineer', 'IT Engineer'])
  })
})
