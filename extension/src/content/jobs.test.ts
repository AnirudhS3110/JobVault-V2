import { beforeEach, describe, expect, it } from 'vitest'
import { collectJobs, createJobMemory } from './jobs'

const CARD = `
  <div data-testid="JobsHomeFeedModuleListCollection">
    <ul>
      <li>
        <a href="https://www.linkedin.com/jobs/view/4012345678/?trk=feed">
          <div><span>Staff Platform Engineer</span></div>
          <div><span>Acme Cloud</span></div>
          <div><span>Pune, India (Hybrid)</span></div>
          <div>Promoted</div><div>Viewed</div><div>Easy Apply</div><div>with verification</div>
          <div>Staff Platform Engineer</div>
        </a>
      </li>
      <li>
        <a href="/jobs/search-results/?keywords=data&currentJobId=4087654321&origin=JOBS_HOME">
          <div><span>Data Analyst</span></div>
          <div><span>Beta Labs</span></div>
          <span>Remote</span>
        </a>
      </li>
      <li>
        <a href="/jobs/view/1112223333/"><span>Only a title</span></a>
      </li>
    </ul>
  </div>
`

function setBody(html: string): void {
  document.body.innerHTML = html
}

beforeEach(() => {
  document.body.innerHTML = ''
})

describe('collectJobs', () => {
  it('reads job cards: title, company and location without chrome lines or repeats', () => {
    setBody(CARD)
    const entries = collectJobs(document, new URL('https://www.linkedin.com/jobs/'), createJobMemory())
    expect(entries).toHaveLength(2)
    expect(entries[0]).toMatchObject({
      id: '4012345678',
      title: 'Staff Platform Engineer',
      company: 'Acme Cloud',
      location: 'Pune, India (Hybrid)',
      text: '',
      cutOff: false,
    })
    expect(entries[1]).toMatchObject({
      id: '4087654321',
      title: 'Data Analyst',
      company: 'Beta Labs',
      location: 'Remote',
      text: '',
    })
  })

  it('adds the opened job description under "About the job"', () => {
    const description = 'Own the billing platform end to end, from the API to the monthly invoices our customers receive.'
    setBody(`
      ${CARD}
      <section>
        <h2>About the job</h2>
        <div><p>${description}</p></div>
      </section>
    `)
    const entries = collectJobs(
      document,
      new URL('https://www.linkedin.com/jobs/view/4012345678/'),
      createJobMemory(),
    )
    const opened = entries.find((entry) => entry.id === '4012345678')
    expect(opened?.text).toBe(description)
    expect(entries.find((entry) => entry.id === '4087654321')?.text).toBe('')
  })

  it('uses currentJobId from the address too', () => {
    const description = 'Build and test the search ranking features used by every recruiter on our platform.'
    setBody(`<section><h2>About the job</h2><p>${description}</p></section>`)
    const entries = collectJobs(
      document,
      new URL('https://www.linkedin.com/jobs/search-results/?currentJobId=4087654321&keywords=data'),
      createJobMemory(),
    )
    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({ id: '4087654321', text: description })
  })

  it('reads each link by itself when one list item holds several jobs', () => {
    setBody(`<ul><li>
      <a href="/jobs/view/1001/"><div>First Role</div><div>Acme</div><div>Pune</div></a>
      <a href="/jobs/view/2002/"><div>Second Role</div><div>Beta</div><div>Delhi</div></a>
    </li></ul>`)
    const entries = collectJobs(document, new URL('https://www.linkedin.com/jobs/'), createJobMemory())
    expect(entries.map(({ title, company }) => [title, company])).toEqual([['First Role', 'Acme'], ['Second Role', 'Beta']])
  })

  it('does not take the previous job description after the address changed until it changes', () => {
    const memory = createJobMemory()
    const first = 'The first job description about maintaining our internal analytics dashboard and reports.'
    const second = 'The second job description about building a new notifications service for candidates.'
    setBody(`
      <a href="/jobs/view/1001/"><div>First Role</div><div>Acme</div><div>Pune</div></a>
      <a href="/jobs/view/2002/"><div>Second Role</div><div>Beta</div><div>Delhi</div></a>
      <section><h2>About the job</h2><p>${first}</p></section>
    `)
    const pageA = new URL('https://www.linkedin.com/jobs/view/1001/')
    expect(collectJobs(document, pageA, memory).find((e) => e.id === '1001')?.text).toBe(first)

    // SPA moves to the second job, but the old description is still in the page.
    const pageB = new URL('https://www.linkedin.com/jobs/view/2002/')
    const stale = collectJobs(document, pageB, memory)
    expect(stale.find((e) => e.id === '2002')?.text).toBe('')
    // LinkedIn is still loading when the page changes a second time.
    expect(collectJobs(document, pageB, memory).find((e) => e.id === '2002')?.text).toBe('')

    // The new description arrives.
    const description = document.querySelector('section p')
    if (description) description.textContent = second
    const fresh = collectJobs(document, pageB, memory)
    expect(fresh.find((e) => e.id === '2002')?.text).toBe(second)
  })
})
