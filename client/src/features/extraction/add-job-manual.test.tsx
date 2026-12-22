import { screen, within } from '@testing-library/react'
import { http } from 'msw'
import { toast } from 'sonner'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LOAD_WAIT, openAddJob, startClock, watchCaches } from '@/test/add-job-helpers'
import { errorEnvelope, NEW_JOB_ID, PAGE_URL } from '@/test/extraction-handlers'
import { server } from '@/test/msw-server'

// Rendering the whole form in jsdom can take a few seconds on a busy machine.
vi.setConfig({ testTimeout: 20_000 })

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

type User = ReturnType<typeof startClock>

async function fillRequired(user: User, url = PAGE_URL) {
  await user.type(await screen.findByLabelText(/Job title/, undefined, LOAD_WAIT), 'Data Analyst')
  await user.type(screen.getByLabelText(/^Company/), 'Initech')
  const source = screen.getByLabelText(/Original posting/)
  if ((source as HTMLInputElement).value === '') await user.type(source, url)
}

describe('Add job: the page and its place in the app', () => {
  it('is at /jobs/new, in the sidebar, and not mistaken for a job', async () => {
    startClock()
    openAddJob('/jobs/new')
    expect(await screen.findByRole('heading', { level: 1, name: 'Add a job' }, LOAD_WAIT)).toBeInTheDocument()
    const nav = screen.getByRole('navigation', { name: 'Main' })
    expect(within(nav).getByRole('link', { name: 'Add job' })).toHaveAttribute('href', '/jobs/new')
    expect(screen.queryByText(/isn't available/)).not.toBeInTheDocument()
  })
})

describe('Add job: enter it by hand', () => {
  it('starts empty, with no visibility chosen, and will not add until one is', async () => {
    const user = startClock()
    const { fake } = openAddJob('/jobs/new?mode=manual')
    await fillRequired(user)
    expect(screen.getByRole('radio', { name: /Public/ })).not.toBeChecked()
    expect(screen.getByRole('radio', { name: /Private/ })).not.toBeChecked()

    await user.click(screen.getByRole('button', { name: 'Add job' }))
    expect(await screen.findByText('Choose who can see this job.')).toBeInTheDocument()
    expect(fake.created).toHaveLength(0)
  })

  it('creates the job with the address, empty fields as null, and goes to it', async () => {
    const user = startClock()
    const toastSuccess = vi.spyOn(toast, 'success')
    const { fake, router, queryClient } = openAddJob('/jobs/new?mode=manual')
    const caches = watchCaches(queryClient)
    await fillRequired(user)
    await user.click(screen.getByRole('radio', { name: /Public/ }))
    await user.click(screen.getByRole('button', { name: 'Add job' }))

    await screen.findByRole('heading', { name: 'The new job' }, LOAD_WAIT)
    expect(fake.created).toHaveLength(1)
    expect(fake.created[0]).toEqual({
      title: 'Data Analyst',
      company: 'Initech',
      department: null,
      sourceUrl: PAGE_URL,
      applicationUrl: null,
      location: null,
      employmentType: null,
      experience: null,
      salary: null,
      internshipDuration: null,
      closingDate: null,
      skills: [],
      description: null,
      contactEmails: [],
      contactPhones: [],
      visibility: 'PUBLIC',
    })
    expect(toastSuccess).toHaveBeenCalledWith('Job added')
    expect(router.state.location.pathname).toBe(`/jobs/${NEW_JOB_ID}`)
    // The page that created the job is replaced, so Back does not return to an empty form.
    expect(router.state.historyAction).toBe('REPLACE')
    expect(caches.exploreOutOfDate()).toBe(true)
    expect(caches.dashboardOutOfDate()).toBe(true)
  })

  it('starts with the link from the address when it is a web address', async () => {
    startClock()
    openAddJob(`/jobs/new?mode=manual&url=${encodeURIComponent(PAGE_URL)}`)
    expect(await screen.findByLabelText(/Original posting/, undefined, LOAD_WAIT)).toHaveValue(PAGE_URL)
  })

  it('ignores a link in the address that is not a web address', async () => {
    startClock()
    openAddJob(`/jobs/new?mode=manual&url=${encodeURIComponent('javascript:alert(1)')}`)
    expect(await screen.findByLabelText(/Original posting/, undefined, LOAD_WAIT)).toHaveValue('')
  })

  it('shows no restricted-site notice unless the person was sent here by one', async () => {
    startClock()
    openAddJob('/jobs/new?mode=manual')
    await screen.findByLabelText(/Job title/, undefined, LOAD_WAIT)
    expect(screen.queryByText(/This website can't be read/)).not.toBeInTheDocument()
  })

  it('"Paste a link instead" goes back to the link form', async () => {
    const user = startClock()
    const { router } = openAddJob('/jobs/new?mode=manual')
    await user.click(await screen.findByRole('button', { name: 'Paste a link instead' }, LOAD_WAIT))
    expect(await screen.findByLabelText('Link to the job posting')).toBeInTheDocument()
    expect(router.state.location.search).toBe('')
  })

  it('puts the server message next to the field it names, without a toast', async () => {
    const user = startClock()
    const toastError = vi.spyOn(toast, 'error')
    openAddJob('/jobs/new?mode=manual')
    server.use(
      http.post('*/api/jobs', () =>
        errorEnvelope(400, 'VALIDATION_ERROR', 'Request validation failed', [{ path: 'sourceUrl', message: 'sourceUrl must not contain credentials' }]),
      ),
    )
    await fillRequired(user)
    await user.click(screen.getByRole('radio', { name: /Private/ }))
    await user.click(screen.getByRole('button', { name: 'Add job' }))

    expect(await screen.findByText('sourceUrl must not contain credentials')).toBeInTheDocument()
    expect(screen.getByLabelText(/Original posting/)).toBeInvalid()
    expect(toastError).not.toHaveBeenCalled()
  })

  it('keeps what was typed and says so in a toast when the server fails', async () => {
    const user = startClock()
    const toastError = vi.spyOn(toast, 'error')
    openAddJob('/jobs/new?mode=manual')
    server.use(http.post('*/api/jobs', () => errorEnvelope(500, 'INTERNAL_SERVER_ERROR', 'Something went wrong')))
    await fillRequired(user)
    await user.click(screen.getByRole('radio', { name: /Private/ }))
    await user.click(screen.getByRole('button', { name: 'Add job' }))

    await vi.waitFor(() => expect(toastError).toHaveBeenCalledWith("Couldn't add this job", expect.anything()), LOAD_WAIT)
    expect(screen.getByLabelText(/Job title/)).toHaveValue('Data Analyst')
  })
})
