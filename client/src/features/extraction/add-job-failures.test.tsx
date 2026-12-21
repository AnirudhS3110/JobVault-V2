import { screen } from '@testing-library/react'
import { http } from 'msw'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { advance, openAddJob, submitLink, startClock, waitUntil } from '@/test/add-job-helpers'
import { errorEnvelope, failureMessages, makeDraft, NEW_JOB_ID, PAGE_URL, RESTRICTED_URL } from '@/test/extraction-handlers'
import { server } from '@/test/msw-server'

// Rendering the whole form in jsdom, with polling pauses jumped over, can take a few seconds on a busy machine.
vi.setConfig({ testTimeout: 20_000 })

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const CASES = [
  { code: 'SITE_RESTRICTED', retry: false },
  { code: 'ACCESS_RESTRICTED', retry: false },
  { code: 'URL_BLOCKED', retry: false },
  { code: 'UNSUPPORTED_CONTENT', retry: false },
  { code: 'PAGE_TIMEOUT', retry: true },
  { code: 'NAVIGATION_FAILED', retry: true },
  { code: 'JOB_LIST', retry: false },
  { code: 'NOTHING_EXTRACTED', retry: false },
  { code: 'RATE_LIMITED', retry: true },
  { code: 'AI_UNAVAILABLE', retry: true },
  { code: 'TASK_TIMEOUT', retry: true },
  { code: 'WORKER_ERROR', retry: true },
  { code: 'QUEUE_UNAVAILABLE', retry: true },
] as const

describe('Add job: a task that fails', () => {
  it.each(CASES)('$code: one sentence from the server above the form, with the link filled in', async ({ code, retry }) => {
    const user = startClock()
    openAddJob('/jobs/new', { script: [], outcome: { kind: 'failed', code } })
    await submitLink(user, PAGE_URL)

    // getByText throws when the sentence is on screen twice, so this also checks that no title repeats it.
    expect(await screen.findByText(failureMessages[code] ?? '', undefined, { timeout: 4000 })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Enter a job by hand' })).toBeInTheDocument()
    expect(screen.getByLabelText(/Original posting/)).toHaveValue(PAGE_URL)
    expect(screen.queryByRole('button', { name: 'Try again' }) !== null).toBe(retry)
    expect(screen.queryByLabelText('Gemini API key')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Use another link' })).not.toBeInTheDocument()
  })

  it('shows the notice and the form on one screen, at the task address', async () => {
    const user = startClock()
    const { router } = openAddJob('/jobs/new', { script: [], outcome: { kind: 'failed', code: 'ACCESS_RESTRICTED' } })
    await submitLink(user, PAGE_URL)
    await screen.findByText(failureMessages.ACCESS_RESTRICTED ?? '', undefined, { timeout: 4000 })

    expect(screen.getByLabelText(/Job title/)).toBeInTheDocument()
    expect(router.state.location.search).toBe('?task=665f1c2e9b1e8a0012340001')
  })

  it('"Try again" reads the same link again as a new task', async () => {
    const user = startClock()
    const { fake, router } = openAddJob('/jobs/new', { script: [], outcome: { kind: 'failed', code: 'PAGE_TIMEOUT' } })
    await submitLink(user, PAGE_URL)
    await user.click(await screen.findByRole('button', { name: 'Try again' }, { timeout: 4000 }))

    await waitUntil(() => expect(fake.submitted).toEqual([PAGE_URL, PAGE_URL]))
    await waitUntil(() => expect(router.state.location.search).toBe('?task=665f1c2e9b1e8a0012340002'))
  })

  it('"Paste a link instead" returns to an empty link form', async () => {
    const user = startClock()
    openAddJob('/jobs/new', { script: [], outcome: { kind: 'failed', code: 'NOTHING_EXTRACTED' } })
    await submitLink(user, PAGE_URL)
    await user.click(await screen.findByRole('button', { name: 'Paste a link instead' }, { timeout: 4000 }))
    expect(await screen.findByLabelText('Link to the job posting')).toHaveValue('')
  })

  it('posts the form with the existing create call and goes to the new job', async () => {
    const user = startClock()
    const { fake, router } = openAddJob('/jobs/new', { script: [], outcome: { kind: 'failed', code: 'ACCESS_RESTRICTED' } })
    await submitLink(user, PAGE_URL)
    await user.type(await screen.findByLabelText(/Job title/, undefined, { timeout: 4000 }), 'Data Analyst')
    await user.type(screen.getByLabelText(/^Company/), 'Initech')
    await user.click(screen.getByRole('radio', { name: /Private/ }))
    await user.click(screen.getByRole('button', { name: 'Add job' }))

    await screen.findByRole('heading', { name: 'The new job' }, { timeout: 4000 })
    expect(fake.created).toHaveLength(1)
    expect(fake.created[0]).toMatchObject({ title: 'Data Analyst', company: 'Initech', sourceUrl: PAGE_URL, visibility: 'PRIVATE' })
    expect(fake.confirms).toHaveLength(0)
    expect(router.state.location.pathname).toBe(`/jobs/${NEW_JOB_ID}`)
  })

  it('renders an unknown failure code with the server sentence, the form and "Try again"', async () => {
    const user = startClock()
    openAddJob('/jobs/new', { script: [], outcome: { kind: 'failed', code: 'SOMETHING_NEW' } })
    await submitLink(user, PAGE_URL)
    expect(await screen.findByText('Extraction failed.', undefined, { timeout: 4000 })).toBeInTheDocument()
    expect(screen.getByLabelText(/Job title/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })
})

describe('Add job: a link that is refused at once', () => {
  it('a restricted site creates no task and opens the manual form with the link filled in', async () => {
    const user = startClock()
    const { fake, router } = openAddJob()
    await submitLink(user, RESTRICTED_URL)

    expect(await screen.findByRole('heading', { name: 'Enter a job by hand' }, { timeout: 4000 })).toBeInTheDocument()
    expect(screen.getByLabelText(/Original posting/)).toHaveValue(RESTRICTED_URL)
    expect(screen.getByText(failureMessages.SITE_RESTRICTED ?? '')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
    expect(router.state.location.search).toContain('mode=manual')
    expect(fake.pollRequests).toHaveLength(0)
    await advance(10_000)
    expect(fake.pollRequests).toHaveLength(0)
  })

  it('reaching the limit (429) has its own text, offers manual entry and no "Try again"', async () => {
    const user = startClock()
    openAddJob()
    server.use(http.post('*/api/extractions', () => errorEnvelope(429, 'EXTRACTION_LIMIT_REACHED', 'You have reached the extraction limit.')))
    await submitLink(user, PAGE_URL)

    const alert = await screen.findByRole('alert', undefined, { timeout: 4000 })
    expect(alert).toHaveTextContent("You've reached the limit for reading links")
    expect(alert).toHaveTextContent('Wait for the ones in progress to finish')
    expect(screen.getByRole('button', { name: 'Enter it by hand' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
  })

  it('an unavailable reader (503) shows the server sentence and "Try again" works once it is back', async () => {
    const user = startClock()
    const { fake } = openAddJob()
    server.use(http.post('*/api/extractions', () => errorEnvelope(503, 'EXTRACTION_UNAVAILABLE', failureMessages.EXTRACTION_UNAVAILABLE ?? ''), { once: true }))
    await submitLink(user, PAGE_URL)

    const alert = await screen.findByRole('alert', undefined, { timeout: 4000 })
    expect(alert).toHaveTextContent(failureMessages.EXTRACTION_UNAVAILABLE ?? '')
    expect(screen.getAllByText(failureMessages.EXTRACTION_UNAVAILABLE ?? '')).toHaveLength(1)
    expect(screen.getByLabelText('Link to the job posting')).toHaveValue(PAGE_URL)

    await user.click(screen.getByRole('button', { name: 'Try again' }))
    await screen.findByRole('list', { name: 'Steps' }, { timeout: 4000 })
    expect(fake.submitted).toEqual([PAGE_URL])
  })

  it('an address the server will not read (400) is shown on the field and clears when edited', async () => {
    const user = startClock()
    openAddJob()
    server.use(http.post('*/api/extractions', () => errorEnvelope(400, 'URL_NOT_ALLOWED', 'This address cannot be opened for extraction.')))
    await submitLink(user, 'http://10.0.0.5/jobs/1')

    expect(await screen.findByText(/We can only read public web pages/, undefined, { timeout: 4000 })).toBeInTheDocument()
    expect(screen.getByLabelText('Link to the job posting')).toBeInvalid()
    await user.type(screen.getByLabelText('Link to the job posting'), '2')
    expect(screen.queryByText(/We can only read public web pages/)).not.toBeInTheDocument()
  })

  it('checks the link before asking the server', async () => {
    const user = startClock()
    const { fake } = openAddJob()
    await submitLink(user, 'ftp://example.com/job')
    expect(await screen.findByText(/Enter a web address that starts with http/)).toBeInTheDocument()
    await user.clear(screen.getByLabelText('Link to the job posting'))
    await user.click(screen.getByRole('button', { name: 'Read the posting' }))
    expect(await screen.findByText('Paste the link to a job posting.')).toBeInTheDocument()
    expect(fake.submitted).toHaveLength(0)
  })

  it('a network failure says so without showing internals', async () => {
    const user = startClock()
    openAddJob()
    server.use(http.post('*/api/extractions', () => Response.error()))
    await submitLink(user, PAGE_URL)
    const alert = await screen.findByRole('alert', undefined, { timeout: 4000 })
    expect(alert).toHaveTextContent("Couldn't start reading the link")
    expect(alert).toHaveTextContent('could not be reached')
  })
})

describe('Add job: manual entry is always one click away', () => {
  it('from the link form, carrying the link typed so far', async () => {
    const user = startClock()
    openAddJob()
    await user.type(await screen.findByLabelText('Link to the job posting'), PAGE_URL)
    await user.click(screen.getByRole('button', { name: 'Enter it by hand' }))
    expect(await screen.findByLabelText(/Original posting/)).toHaveValue(PAGE_URL)
  })

  it('from the progress screen, even while the reading is still going', async () => {
    const user = startClock()
    openAddJob()
    await submitLink(user, PAGE_URL)
    await screen.findByRole('list', { name: 'Steps' })
    await user.click(screen.getByRole('button', { name: 'Enter it by hand' }))
    expect(await screen.findByLabelText(/Original posting/)).toHaveValue(PAGE_URL)
  })

  it('a task that never leaves the queue says so after 30 seconds', async () => {
    const user = startClock()
    openAddJob('/jobs/new', { script: Array.from({ length: 40 }, () => ({ status: 'QUEUED' as const, stage: 'QUEUED' })), outcome: { kind: 'completed', data: makeDraft() } })
    await submitLink(user, PAGE_URL)
    await screen.findByRole('list', { name: 'Steps' })
    expect(screen.queryByText(/Still waiting to start/)).not.toBeInTheDocument()
    await advance(25_000)
    expect(screen.queryByText(/Still waiting to start/)).not.toBeInTheDocument()
    await advance(6_000)
    expect(await screen.findByText(/Still waiting to start/)).toBeInTheDocument()
  })
})
