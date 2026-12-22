import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { meSignedIn } from '@/test/auth-handlers'
import { expectNoAxeViolations } from '@/test/axe'
import { contactsFail, fakeContactsServer, makeContactCompany, makeContactJob } from '@/test/contacts-handlers'
import { fakeJobsServer, JOB_ID, makeJob } from '@/test/jobs-handlers'
import { server } from '@/test/msw-server'
import { renderApp } from '@/test/render'

const LOAD_WAIT = { timeout: 3000 }
const GIVE_UP_WAIT = { timeout: 6000 }
const SLOW = 30_000
const JOB_A = 'a'.repeat(24)
const JOB_B = 'b'.repeat(24)
const JOB_C = 'c'.repeat(24)
const JOB_D = 'd'.repeat(24)
const JOB_E = 'e'.repeat(24)
const COMMUNITY = { id: 'c0'.repeat(12), name: 'Batch 2027' }
const CAMPUS = { id: 'c1'.repeat(12), name: 'Campus Placements 2027' }

function open(companies: Parameters<typeof fakeContactsServer>[0], path = '/contacts') {
  const fake = fakeContactsServer(companies)
  server.use(meSignedIn(), ...fake.handlers)
  return { fake, ...renderApp(path) }
}

const rows = async () => {
  const list = await screen.findByRole('list', { name: 'Companies' }, LOAD_WAIT)
  return { list, items: within(list).getAllByRole('listitem') }
}

const sampleCompanies = () => [
  makeContactCompany({
    company: 'Acme Technologies',
    emails: ['careers@acme.example', 'hr@acme.example'],
    phones: ['+91 98765 43210'],
    jobs: [
      makeContactJob({ id: JOB_A, title: 'Backend Engineer', visibility: 'PUBLIC' }),
      makeContactJob({ id: JOB_B, title: 'QA Intern', visibility: 'COMMUNITY', communities: [COMMUNITY] }),
      makeContactJob({ id: JOB_C, title: 'Designer', visibility: 'PRIVATE' }),
    ],
    jobCount: 5,
  }),
  makeContactCompany({
    company: 'Contoso',
    emails: ['priya.hr@contoso.example'],
    phones: [],
    jobs: [makeContactJob({ id: JOB_D, title: 'Data Analyst', visibility: 'COMMUNITY', communities: [CAMPUS] })],
    jobCount: 1,
  }),
  makeContactCompany({
    company: 'Northwind',
    emails: [],
    phones: ['+1 (415) 555-2671'],
    jobs: [makeContactJob({ id: JOB_E, title: 'React Intern', visibility: 'PRIVATE' })],
    jobCount: 1,
  }),
]

describe('HR contacts page', () => {
  it('lists companies with their contacts, jobs, labels for who can see them and the count beyond three', async () => {
    open(sampleCompanies(), '/contacts')
    const { list, items } = await rows()
    expect(items).toHaveLength(3)

    const acme = items[0]!
    expect(within(acme).getByRole('heading', { level: 2, name: 'Acme Technologies' })).toBeInTheDocument()
    expect(within(acme).getByRole('link', { name: 'Backend Engineer' })).toHaveAttribute('href', `/jobs/${JOB_A}`)
    expect(within(acme).getByRole('link', { name: 'QA Intern' })).toHaveAttribute('href', `/jobs/${JOB_B}`)
    expect(within(acme).getByRole('link', { name: 'Designer' })).toHaveAttribute('href', `/jobs/${JOB_C}`)
    expect(acme).toHaveTextContent('From Backend Engineer, QA Intern (Batch 2027) and Designer (Only you) · +2 more')
    expect(within(acme).getByRole('button', { name: 'Copy careers@acme.example' })).toBeInTheDocument()
    expect(within(acme).getByRole('button', { name: 'Copy hr@acme.example' })).toBeInTheDocument()
    expect(within(acme).getByRole('button', { name: 'Copy +91 98765 43210' })).toBeInTheDocument()

    const contoso = items[1]!
    expect(contoso).toHaveTextContent('From Data Analyst (Campus Placements 2027)')
    expect(contoso).not.toHaveTextContent('+0 more')

    const northwind = items[2]!
    expect(northwind).toHaveTextContent('From React Intern (Only you)')
    expect(within(northwind).getByRole('button', { name: 'Copy +1 (415) 555-2671' })).toBeInTheDocument()
    expect(screen.getByRole('navigation', { name: 'Main' })).toContainElement(screen.getByRole('link', { name: 'HR contacts' }))
    expect(screen.getByRole('link', { name: 'HR contacts' })).toHaveAttribute('aria-current', 'page')
    expect(list).toBeInTheDocument()
  })

  it('titles the page HR contacts and keeps q in the URL like Explore', async () => {
    const { router } = open(sampleCompanies(), '/contacts?q=acme')
    await rows()
    expect(screen.getByRole('heading', { level: 1, name: 'HR contacts' })).toBeInTheDocument()
    await waitFor(() => expect(document.title).toBe('HR contacts – JobVault'))
    expect(screen.getByRole('searchbox', { name: 'Search by company' })).toHaveValue('acme')
    expect(router.state.location.search).toBe('?q=acme')
  })

  it('searches by company, resetting to page 1, and clears the search', async () => {
    const user = userEvent.setup()
    const companies = [
      ...Array.from({ length: 22 }, (_, index) =>
        makeContactCompany({ company: `Beta ${index + 1}`, emails: [`hr${index + 1}@beta.example`], phones: [], jobs: [makeContactJob({ id: `${index + 1}`.padStart(24, '0'), title: `Role ${index + 1}` })] }),
      ),
      ...sampleCompanies(),
      makeContactCompany({ company: 'Acme Labs', emails: ['jobs@acmelabs.example'], jobs: [makeContactJob({ id: 'f'.repeat(24), title: 'Analyst' })], phones: [], jobCount: 1 }),
    ]
    const { fake, router } = open(companies, '/contacts?page=2')
    await rows()

    const box = screen.getByRole('searchbox', { name: 'Search by company' })
    await user.type(box, 'acme{Enter}')

    await waitFor(() => expect(router.state.location.search).toBe('?q=acme'), LOAD_WAIT)
    await waitFor(() => expect(fake.requests.at(-1)?.searchParams.get('q')).toBe('acme'), LOAD_WAIT)
    expect(fake.requests.at(-1)?.searchParams.get('page')).toBe('1')
    expect(fake.requests.at(-1)?.searchParams.get('limit')).toBe('20')
    await waitFor(() => expect(within(screen.getByRole('list', { name: 'Companies' })).getAllByRole('listitem')).toHaveLength(2), LOAD_WAIT)

    await user.click(screen.getByRole('button', { name: 'Clear the search box' }))
    await waitFor(() => expect(router.state.location.search).toBe(''), LOAD_WAIT)
    expect(screen.getByRole('searchbox', { name: 'Search by company' })).toHaveValue('')
    await waitFor(() => expect(within(screen.getByRole('list', { name: 'Companies' })).getAllByRole('listitem')).toHaveLength(20), LOAD_WAIT)
  })

  it('says when no company matches the search and clears it from the empty state', async () => {
    const user = userEvent.setup()
    const { router } = open(sampleCompanies(), '/contacts?q=zzz')
    expect(await screen.findByRole('heading', { name: 'No companies match your search' }, LOAD_WAIT)).toBeInTheDocument()
    expect(screen.getByText(/Nothing matched “zzz”/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Clear search' }))
    await waitFor(() => expect(router.state.location.search).toBe(''), LOAD_WAIT)
    await rows()
  })

  it('shows the empty state when there are no contacts yet', async () => {
    open([])
    expect(await screen.findByRole('heading', { name: 'No HR contacts yet' }, LOAD_WAIT)).toBeInTheDocument()
    expect(screen.getByText(/When a job you can see lists an HR email or phone number/)).toBeInTheDocument()
  })

  it('shows the page-beyond-end state and goes to the first page', async () => {
    const user = userEvent.setup()
    const { router } = open(sampleCompanies(), '/contacts?page=4')
    expect(await screen.findByRole('heading', { name: 'No contacts on this page' }, LOAD_WAIT)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Go to first page' }))
    await waitFor(() => expect(router.state.location.search).toBe(''), LOAD_WAIT)
    await rows()
  })

  it('pages with Previous and Next, keeping the previous page on screen while the next loads', async () => {
    const user = userEvent.setup()
    const companies = Array.from({ length: 45 }, (_, index) =>
      makeContactCompany({ company: `Company ${index + 1}`, emails: [`hr@company${index + 1}.example`] }),
    )
    let release: () => void = () => undefined
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const fake = fakeContactsServer(companies, {
      beforeResponse: (url) => (url.searchParams.get('page') === '2' ? gate : undefined),
    })
    server.use(meSignedIn(), ...fake.handlers)
    const { router } = renderApp('/contacts')
    const { items } = await rows()
    expect(items).toHaveLength(20)
    expect(screen.getByRole('status')).toHaveTextContent('45 companies')
    expect(screen.getByText('Page 1 of 3')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Next' }))
    await waitFor(() => expect(router.state.location.search).toBe('?page=2'), LOAD_WAIT)
    expect(within(screen.getByRole('list', { name: 'Companies' })).getAllByRole('listitem')).toHaveLength(20)
    expect(screen.getByRole('list', { name: 'Companies' })).toHaveAttribute('aria-busy', 'true')

    await act(async () => {
      release()
      await Promise.resolve()
    })
    await waitFor(() => expect(within(screen.getByRole('list', { name: 'Companies' })).getByRole('heading', { name: 'Company 21' })).toBeInTheDocument(), LOAD_WAIT)
    await waitFor(() => expect(screen.getByRole('list', { name: 'Companies' })).toHaveAttribute('aria-busy', 'false'), LOAD_WAIT)

    await user.click(screen.getByRole('button', { name: 'Previous' }))
    await waitFor(() => expect(router.state.location.search).toBe(''), LOAD_WAIT)
    await waitFor(() => expect(within(screen.getByRole('list', { name: 'Companies' })).getByRole('heading', { name: 'Company 1' })).toBeInTheDocument(), LOAD_WAIT)
  })

  it('shows the loading state before the first answer', async () => {
    let release: () => void = () => undefined
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const fake = fakeContactsServer(sampleCompanies(), { beforeResponse: () => gate })
    server.use(meSignedIn(), ...fake.handlers)
    renderApp('/contacts')
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Loading HR contacts'), LOAD_WAIT)

    await act(async () => {
      release()
      await Promise.resolve()
    })
    await rows()
  })

  it('shows an error with a retry when the list cannot be loaded', async () => {
    const user = userEvent.setup()
    server.use(meSignedIn(), contactsFail())
    renderApp('/contacts')
    const alert = await screen.findByRole('alert', {}, GIVE_UP_WAIT)
    expect(alert).toHaveTextContent("Couldn't load HR contacts")

    server.use(...fakeContactsServer(sampleCompanies()).handlers)
    await user.click(within(alert).getByRole('button', { name: 'Try again' }))
    await rows()
  }, 15_000)

  it('keeps a long email inside its chip', async () => {
    const long = `${'a'.repeat(230)}@acme.example`
    open([makeContactCompany({ company: 'Long Co', emails: [long], phones: [], jobs: [makeContactJob()] })])
    const button = await screen.findByRole('button', { name: `Copy ${long}` }, LOAD_WAIT)
    expect(button).toHaveClass('max-w-full')
    expect(within(button).getByText(long)).toHaveClass('wrap-anywhere')
  })

  it('opens a job from a row and goes back to the contacts page with its search', async () => {
    const user = userEvent.setup()
    const contactJob = makeContactJob({ id: JOB_ID, title: 'Backend Engineer' })
    const contacts = fakeContactsServer([makeContactCompany({ jobs: [contactJob], jobCount: 1 })])
    const jobs = fakeJobsServer([makeJob({ id: JOB_ID, title: 'Backend Engineer', description: 'Call +91 98765 43210.' })])
    server.use(meSignedIn(), ...contacts.handlers, ...jobs.handlers)
    const { router } = renderApp('/contacts?q=acme')
    const link = await screen.findByRole('link', { name: 'Backend Engineer' }, LOAD_WAIT)
    await user.click(link)
    await screen.findByRole('heading', { level: 1, name: 'Backend Engineer' }, LOAD_WAIT)

    await user.click(screen.getByRole('link', { name: 'Back to HR contacts' }))
    await waitFor(() => expect(router.state.location.pathname + router.state.location.search).toBe('/contacts?q=acme'), LOAD_WAIT)
  })

  it('finds no automated accessibility violations', async () => {
    open(sampleCompanies(), '/contacts')
    await rows()
    await expectNoAxeViolations()
  }, SLOW)
})
