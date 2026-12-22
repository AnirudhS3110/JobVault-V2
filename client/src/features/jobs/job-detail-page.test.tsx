import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { meSignedIn } from '@/test/auth-handlers'
import { server } from '@/test/msw-server'
import { renderApp } from '@/test/render'
import { fakeJobsServer, jobDetail, jobDetailNotFound, JOB_ID, makeJob, serverErrorEnvelope } from '@/test/jobs-handlers'
import { http } from 'msw'

const SLOW_TEST_TIMEOUT = 15_000
const GIVE_UP_WAIT = { timeout: 6000 }
const LOAD_WAIT = { timeout: 3000 }
const title = (name: string) => screen.findByRole('heading', { level: 1, name }, LOAD_WAIT)

describe('job page', () => {
  it('shows the job with its full description and facts', async () => {
    server.use(
      meSignedIn(),
      jobDetail(makeJob({ title: 'Backend Engineer', company: 'Acme', description: 'Build APIs\n\nWork with Node.js', salary: '$100k', experience: '2+ years', internshipDuration: '6 months' })),
    )
    renderApp(`/jobs/${JOB_ID}`)

    await title('Backend Engineer')
    expect(screen.getByText('Acme')).toBeInTheDocument()
    expect(screen.getByText(/Build APIs/)).toBeInTheDocument()
    const facts = within(screen.getByRole('complementary', { name: 'Job details' }))
    for (const text of ['Remote', 'Full-time', '$100k', '2+ years', '6 months', 'Jane Doe', '15 Dec 2026', '31 Jan 2099']) {
      expect(facts.getByText(text)).toBeInTheDocument()
    }
    expect(screen.getByRole('list', { name: 'Skills' })).toHaveTextContent('Node.js')
  })

  it('shows markup in any field as plain text and keeps line breaks of the description', async () => {
    const markup = '<script>alert(1)</script><img src=x onerror=alert(2)>\nsecond line'
    server.use(meSignedIn(), jobDetail(makeJob({ title: '<b>Boss</b>', description: markup, company: '<i>Corp</i>' })))
    renderApp(`/jobs/${JOB_ID}`)

    await title('<b>Boss</b>')
    const description = screen.getByText(/<script>alert\(1\)<\/script>/)
    expect(description.textContent).toBe(markup)
    expect(description).toHaveClass('whitespace-pre-wrap')
    expect(document.querySelector('main script, main img, main b, main i')).toBeNull()
  })

  it('draws contacts in the description as inline copy buttons and lists the job contacts in its facts as chips', async () => {
    server.use(
      meSignedIn(),
      jobDetail(
        makeJob({
          description: 'Write to careers@acme.example or call +91 98765 43210.',
          contactEmails: ['careers@acme.example', 'hr@acme.example'],
          contactPhones: ['+91 98765 43210'],
        }),
      ),
    )
    renderApp(`/jobs/${JOB_ID}`)
    await title('Backend Engineer')

    const description = screen.getByRole('heading', { level: 2, name: 'About this job' }).closest('section')!
    expect(within(description).getByRole('button', { name: 'Copy careers@acme.example' })).toHaveTextContent('careers@acme.example')
    expect(within(description).getByRole('button', { name: 'Copy +91 98765 43210' })).toHaveTextContent('+91 98765 43210')

    const facts = within(screen.getByRole('complementary', { name: 'Job details' }))
    expect(facts.getByText('HR contact')).toBeInTheDocument()
    expect(facts.getByRole('button', { name: 'Copy careers@acme.example' })).toBeInTheDocument()
    expect(facts.getByRole('button', { name: 'Copy hr@acme.example' })).toBeInTheDocument()
    expect(facts.getByRole('button', { name: 'Copy +91 98765 43210' })).toBeInTheDocument()
  })

  it('opens the source and application links in a new tab without leaking the opener', async () => {
    server.use(meSignedIn(), jobDetail(makeJob({ sourceUrl: 'https://careers.example.com/jobs/1', applicationUrl: 'https://apply.example.com/now' })))
    renderApp(`/jobs/${JOB_ID}`)
    await title('Backend Engineer')

    const source = screen.getByRole('link', { name: /careers\.example\.com/ })
    const apply = screen.getByRole('link', { name: /apply\.example\.com/ })
    for (const link of [source, apply]) {
      expect(link).toHaveAttribute('target', '_blank')
      expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    }
    expect(source).toHaveAttribute('href', 'https://careers.example.com/jobs/1')
  })

  it('does not turn a javascript: address into a link', async () => {
    server.use(meSignedIn(), jobDetail(makeJob({ sourceUrl: 'javascript:alert(1)', applicationUrl: null })))
    renderApp(`/jobs/${JOB_ID}`)
    await title('Backend Engineer')

    expect(screen.queryByRole('link', { name: /alert/ })).not.toBeInTheDocument()
    expect(screen.getByText('javascript:alert(1)')).toBeInTheDocument()
  })

  it('leaves out the facts a job does not have, and says when there is no description', async () => {
    server.use(
      meSignedIn(),
      jobDetail(makeJob({ description: null, applicationUrl: null, location: null, employmentType: null, experience: null, salary: null, closingDate: null, skills: [], createdBy: null })),
    )
    renderApp(`/jobs/${JOB_ID}`)
    await title('Backend Engineer')

    expect(screen.getByText('No description was provided.')).toBeInTheDocument()
    expect(screen.getByText('Unknown contributor')).toBeInTheDocument()
    for (const label of ['Location', 'Salary', 'Experience', 'Apply', 'Closing date', 'Department']) {
      expect(screen.queryByText(label)).not.toBeInTheDocument()
    }
  })

  it('shows the department label, not the raw code', async () => {
    server.use(meSignedIn(), jobDetail(makeJob({ department: 'DATA_AI' })))
    renderApp(`/jobs/${JOB_ID}`)
    await title('Backend Engineer')

    const facts = within(screen.getByRole('complementary', { name: 'Job details' }))
    expect(facts.getByText('Department')).toBeInTheDocument()
    expect(facts.getByText('Data & AI')).toBeInTheDocument()
    expect(facts.queryByText('DATA_AI')).not.toBeInTheDocument()
  })

  it('shows the visibility only to the owner', async () => {
    server.use(meSignedIn(), jobDetail(makeJob({ isOwner: true, visibility: 'PRIVATE' })))
    renderApp(`/jobs/${JOB_ID}`)

    await title('Backend Engineer')
    expect(screen.getByText('Private')).toBeInTheDocument()
  })

  it('shows no visibility badge to other people', async () => {
    server.use(meSignedIn(), jobDetail(makeJob({ isOwner: false })))
    renderApp(`/jobs/${JOB_ID}`)

    await title('Backend Engineer')
    expect(screen.queryByText('Public')).not.toBeInTheDocument()
  })

  it('saves and un-saves from the job page', async () => {
    const user = userEvent.setup()
    const fake = fakeJobsServer([makeJob()])
    server.use(meSignedIn(), ...fake.handlers)
    renderApp(`/jobs/${JOB_ID}`)
    await title('Backend Engineer')

    await user.click(screen.getByRole('button', { name: 'Save Backend Engineer' }))
    expect(screen.getByRole('button', { name: 'Unsave Backend Engineer' })).toBeInTheDocument()
    await waitFor(() => expect(fake.saves).toEqual([JOB_ID]), LOAD_WAIT)

    await user.click(screen.getByRole('button', { name: 'Unsave Backend Engineer' }))
    await user.click(await screen.findByRole('button', { name: 'Remove from tracker' }))
    await waitFor(() => expect(fake.deletes).toHaveLength(1), LOAD_WAIT)
    expect(screen.getByRole('button', { name: 'Save Backend Engineer' })).toBeInTheDocument()
  })

  it('shows the same saved state on the job page as in the list after saving from the list', async () => {
    const user = userEvent.setup()
    const fake = fakeJobsServer([makeJob()])
    server.use(meSignedIn(), ...fake.handlers)
    renderApp('/explore')
    await user.click(await screen.findByRole('button', { name: 'Save Backend Engineer' }, LOAD_WAIT))
    await waitFor(() => expect(fake.saves).toEqual([JOB_ID]), LOAD_WAIT)

    await user.click(screen.getByRole('link', { name: 'Backend Engineer' }))

    await title('Backend Engineer')
    expect(screen.getByRole('button', { name: 'Unsave Backend Engineer' })).toBeInTheDocument()
  })

  it('goes back to the Explore page the person came from, with its search and page', async () => {
    const user = userEvent.setup()
    const fake = fakeJobsServer([makeJob()])
    server.use(meSignedIn(), ...fake.handlers)
    const { router } = renderApp('/explore?q=backend&page=1')
    await user.click(await screen.findByRole('link', { name: 'Backend Engineer' }, LOAD_WAIT))
    await title('Backend Engineer')

    await user.click(screen.getByRole('link', { name: 'Back to Explore' }))

    expect(router.state.location.pathname + router.state.location.search).toBe('/explore?q=backend&page=1')
  })

  it('goes back to the tracker when that is where the person came from', async () => {
    const fake = fakeJobsServer([makeJob()])
    server.use(meSignedIn(), ...fake.handlers)
    const { router } = renderApp(`/jobs/${JOB_ID}`)
    await router.navigate(`/jobs/${JOB_ID}`, { state: { from: '/tracker?application=ab' } })
    await title('Backend Engineer')

    expect(screen.getByRole('link', { name: 'Back to Tracker' })).toHaveAttribute('href', '/tracker?application=ab')
  })

  it('ignores a place it does not know and goes to Explore', async () => {
    const fake = fakeJobsServer([makeJob()])
    server.use(meSignedIn(), ...fake.handlers)
    const { router } = renderApp(`/jobs/${JOB_ID}`)
    await router.navigate(`/jobs/${JOB_ID}`, { state: { from: 'https://evil.example/explore' } })
    await title('Backend Engineer')

    expect(screen.getByRole('link', { name: 'Back to Explore' })).toHaveAttribute('href', '/explore')
  })

  it('goes back to Explore from the link', async () => {
    const user = userEvent.setup()
    const fake = fakeJobsServer([makeJob()])
    server.use(meSignedIn(), ...fake.handlers)
    const { router } = renderApp(`/jobs/${JOB_ID}`)
    await title('Backend Engineer')

    await user.click(screen.getByRole('link', { name: 'Back to Explore' }))

    expect(router.state.location.pathname).toBe('/explore')
  })
})

describe('job page when the job is not available', () => {
  it('says so on a 404 without saying why, and links back to Explore', async () => {
    server.use(meSignedIn(), jobDetailNotFound())
    renderApp(`/jobs/${JOB_ID}`)

    expect(await screen.findByRole('heading', { name: "This job isn't available" }, LOAD_WAIT)).toBeInTheDocument()
    expect(screen.getByText(/removed, made private by the person who shared it, shared in a community you are not in, or never existed/)).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: 'Back to Explore' }).length).toBeGreaterThan(0)
  })

  it('does not ask the server about an id that cannot be real', async () => {
    // No handler for /api/jobs/...: a request would fail the test (onUnhandledFrame: 'error').
    server.use(meSignedIn())
    renderApp('/jobs/not-an-id')

    expect(await screen.findByRole('heading', { name: "This job isn't available" }, LOAD_WAIT)).toBeInTheDocument()
  })
})

describe('job page when loading fails', () => {
  it(
    'shows an error with a retry for a server failure, not the "not available" page',
    async () => {
      const user = userEvent.setup()
      server.use(meSignedIn(), http.get(`*/api/jobs/${JOB_ID}`, () => serverErrorEnvelope()))
      renderApp(`/jobs/${JOB_ID}`)

      const alert = await screen.findByRole('alert', {}, GIVE_UP_WAIT)
      expect(alert).toHaveTextContent("Couldn't load this job")
      expect(screen.queryByText("This job isn't available")).not.toBeInTheDocument()

      server.resetHandlers(meSignedIn(), jobDetail(makeJob()))
      await user.click(screen.getByRole('button', { name: 'Try again' }))
      await title('Backend Engineer')
    },
    SLOW_TEST_TIMEOUT,
  )

  it(
    'shows an error, not a crash, for an answer of the wrong shape',
    async () => {
      server.use(meSignedIn(), http.get(`*/api/jobs/${JOB_ID}`, () => Response.json({ success: true, data: { job: { id: JOB_ID } } })))
      renderApp(`/jobs/${JOB_ID}`)

      expect(await screen.findByRole('alert', {}, GIVE_UP_WAIT)).toHaveTextContent("Couldn't load this job")
    },
    SLOW_TEST_TIMEOUT,
  )
})
