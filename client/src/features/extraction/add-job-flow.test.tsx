import { screen } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { advance, openAddJob, reviewForm, startClock, submitLink, waitUntil, watchCaches } from '@/test/add-job-helpers'
import { errorEnvelope, makeDraft, makeTask, NEW_JOB_ID, PAGE_URL } from '@/test/extraction-handlers'
import { makeJob } from '@/test/jobs-handlers'
import { server } from '@/test/msw-server'

const jobBody = makeJob({ id: NEW_JOB_ID, isOwner: true })
let toastSuccess: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  toastSuccess = vi.spyOn(toast, 'success')
})
// Rendering the whole form in jsdom, with polling pauses jumped over, can take a few seconds on a busy machine.
vi.setConfig({ testTimeout: 20_000 })

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('Add job: paste a link', () => {
  it('reads a link, shows the steps, then the draft to check, then adds the job', async () => {
    const user = startClock()
    const { fake, router, queryClient } = openAddJob()
    const caches = watchCaches(queryClient)
    await submitLink(user, PAGE_URL)

    // Progress by the name of the step: no percentage.
    const steps = await screen.findByRole('list', { name: 'Steps' })
    expect(steps).toHaveTextContent('Waiting in line')
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()
    expect(router.state.location.search).toBe('?task=665f1c2e9b1e8a0012340001')
    expect(fake.submitted).toEqual([PAGE_URL])

    await advance(2000)
    await waitUntil(() => expect(screen.getByRole('listitem', { current: 'step' })).toHaveTextContent('Checking the address'))
    await advance(2000)
    await waitUntil(() => expect(screen.getByRole('listitem', { current: 'step' })).toHaveTextContent('Opening the page'))

    await advance(6000)
    await reviewForm()
    expect(screen.getByLabelText(/Job title/)).toHaveValue('Backend Engineer')
    expect(screen.getByLabelText(/^Company/)).toHaveValue('Acme')
    expect(screen.getByLabelText('Closing date')).toHaveValue('2027-01-31')
    expect(screen.getByRole('radio', { name: /Public/ })).not.toBeChecked()
    expect(screen.getByRole('radio', { name: /Private/ })).not.toBeChecked()

    await user.click(screen.getByRole('radio', { name: /Private/ }))
    await user.click(screen.getByRole('button', { name: 'Add job' }))

    await screen.findByRole('heading', { name: 'The new job' }, { timeout: 4000 })
    expect(router.state.location.pathname).toBe(`/jobs/${NEW_JOB_ID}`)
    expect(toastSuccess).toHaveBeenCalledWith('Job added')
    expect(fake.confirms).toHaveLength(1)
    expect(fake.confirms[0]?.body).toMatchObject({ title: 'Backend Engineer', company: 'Acme', visibility: 'PRIVATE', closingDate: '2027-01-31', applicationUrl: null })
    expect('sourceUrl' in (fake.confirms[0]?.body ?? {})).toBe(false)
    // Explore, My contributions and the dashboard's "jobs contributed" must look again.
    expect(caches.exploreOutOfDate()).toBe(true)
    expect(caches.dashboardOutOfDate()).toBe(true)
  })

  it('shows the steps at once, without waiting for the first check to be answered', async () => {
    const user = startClock()
    openAddJob()
    let release: () => void = () => undefined
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    server.use(
      http.get('*/api/extractions/:id', async () => {
        await gate
        return HttpResponse.json({ success: true, data: { task: makeTask() } })
      }),
    )
    await submitLink(user, PAGE_URL)
    // The task that the start request returned is already in the cache, so there is no loading screen in between.
    expect(await screen.findByRole('list', { name: 'Steps' }, { timeout: 4000 })).toBeInTheDocument()
    expect(screen.queryByText('Loading your draft…')).not.toBeInTheDocument()
    release()
  })

  it('does not say anything about AI unless the draft used it', async () => {
    const user = startClock()
    openAddJob('/jobs/new', { script: [] })
    await submitLink(user, PAGE_URL)
    await reviewForm()
    expect(screen.queryByText(/AI service/)).not.toBeInTheDocument()
  })

  it('tells the person when an AI service helped, and what it can get wrong', async () => {
    const user = startClock()
    openAddJob('/jobs/new', { script: [], outcome: { kind: 'completed', data: makeDraft({ usedAi: true }) } })
    await submitLink(user, PAGE_URL)
    await reviewForm()
    expect(screen.getByText('Some details were filled in with the help of an AI service')).toBeInTheDocument()
    expect(screen.getByText(/check every field/)).toBeInTheDocument()
  })
})

/** A finished draft is shown at once: an empty script answers the outcome on the first poll. */
async function openReview(overrides: Parameters<typeof makeDraft>[0] = {}) {
  const user = startClock()
  const view = openAddJob('/jobs/new', { script: [], outcome: { kind: 'completed', data: makeDraft(overrides) } })
  await submitLink(user, PAGE_URL)
  await reviewForm()
  return { user, ...view }
}

describe('Add job: checking the draft', () => {
  it('refuses to add until Public or Private is chosen, and sends nothing', async () => {
    const { user, fake } = await openReview()
    await user.click(screen.getByRole('button', { name: 'Add job' }))
    expect(await screen.findByText('Choose who can see this job.')).toBeInTheDocument()
    expect(fake.confirms).toHaveLength(0)
  })

  it('sends one request however fast the button is clicked', async () => {
    const { user, fake } = await openReview()
    await user.click(screen.getByRole('radio', { name: /Public/ }))
    await user.dblClick(screen.getByRole('button', { name: 'Add job' }))
    await screen.findByRole('heading', { name: 'The new job' }, { timeout: 4000 })
    expect(fake.confirms).toHaveLength(1)
    expect(fake.confirms[0]?.body).toMatchObject({ visibility: 'PUBLIC' })
  })

  it('goes to the job also when the server says it was confirmed before (200)', async () => {
    const { user, router } = await openReview()
    server.use(
      http.post('*/api/extractions/:id/confirm', () =>
        HttpResponse.json({ success: true, data: { job: { ...jobBody, id: NEW_JOB_ID } } }, { status: 200 }),
      ),
    )
    await user.click(screen.getByRole('radio', { name: /Private/ }))
    await user.click(screen.getByRole('button', { name: 'Add job' }))
    await screen.findByRole('heading', { name: 'The new job' }, { timeout: 4000 })
    expect(router.state.location.pathname).toBe(`/jobs/${NEW_JOB_ID}`)
  })

  it('says which required details the page did not state, and will not add without them', async () => {
    const { user, fake } = await openReview({ company: null })
    expect(screen.getByText("We couldn't find: Company. Fill in what's missing below.")).toBeInTheDocument()
    expect(screen.getByLabelText(/^Company/)).toHaveValue('')
    await user.click(screen.getByRole('radio', { name: /Private/ }))
    await user.click(screen.getByRole('button', { name: 'Add job' }))
    expect(await screen.findByText('Company is required')).toBeInTheDocument()
    expect(fake.confirms).toHaveLength(0)
  })

  it('shows text from the page literally', async () => {
    await openReview({ title: '<img src=x onerror=alert(1)>', description: '<b>bold</b> & <script>x</script>' })
    expect(screen.getByLabelText(/Job title/)).toHaveValue('<img src=x onerror=alert(1)>')
    expect(screen.getByLabelText('Description')).toHaveValue('<b>bold</b> & <script>x</script>')
    expect(document.querySelector('img[src="x"]')).toBeNull()
    expect(document.querySelector('script')).toBeNull()
  })

  it('fills the department from the draft and sends it when adding', async () => {
    const { user, fake } = await openReview({ department: 'DATA_AI' })
    expect(screen.getByLabelText('Department')).toHaveValue('DATA_AI')

    await user.click(screen.getByRole('radio', { name: /Private/ }))
    await user.click(screen.getByRole('button', { name: 'Add job' }))

    await screen.findByRole('heading', { name: 'The new job' }, { timeout: 4000 })
    expect(fake.confirms[0]?.body).toMatchObject({ department: 'DATA_AI' })
  })

  it('puts the server message next to the field it names, without a toast', async () => {
    const { user } = await openReview()
    const toastError = vi.spyOn(toast, 'error')
    server.use(
      http.post('*/api/extractions/:id/confirm', () =>
        errorEnvelope(400, 'VALIDATION_ERROR', 'Request validation failed', [{ path: 'title', message: 'That title is not allowed' }]),
      ),
    )
    await user.click(screen.getByRole('radio', { name: /Private/ }))
    await user.click(screen.getByRole('button', { name: 'Add job' }))
    expect(await screen.findByText('That title is not allowed')).toBeInTheDocument()
    expect(screen.getByLabelText(/Job title/)).toBeInvalid()
    expect(toastError).not.toHaveBeenCalled()
  })

  it('keeps what was typed and says so in a toast when saving fails', async () => {
    const { user } = await openReview()
    const toastError = vi.spyOn(toast, 'error')
    server.use(http.post('*/api/extractions/:id/confirm', () => errorEnvelope(500, 'INTERNAL_SERVER_ERROR', 'Something went wrong')))
    await user.type(screen.getByLabelText(/Job title/), ' (remote)')
    await user.click(screen.getByRole('radio', { name: /Private/ }))
    await user.click(screen.getByRole('button', { name: 'Add job' }))
    await waitUntil(() => expect(toastError).toHaveBeenCalledWith("Couldn't add this job", expect.anything()))
    expect(screen.getByLabelText(/Job title/)).toHaveValue('Backend Engineer (remote)')
    expect(screen.getByRole('button', { name: 'Add job' })).toBeEnabled()
  })

  it('shows that the draft has expired when saving finds no draft (404)', async () => {
    const { user } = await openReview()
    server.use(http.post('*/api/extractions/:id/confirm', () => errorEnvelope(404, 'NOT_FOUND', 'Extraction task not found')))
    await user.click(screen.getByRole('radio', { name: /Private/ }))
    await user.click(screen.getByRole('button', { name: 'Add job' }))
    expect(await screen.findByRole('heading', { name: 'This draft has expired' })).toBeInTheDocument()
  })

  it('says a draft can be saved only once when its job has been deleted (409)', async () => {
    const { user } = await openReview()
    server.use(http.post('*/api/extractions/:id/confirm', () => errorEnvelope(409, 'EXTRACTION_ALREADY_CONFIRMED', 'Gone')))
    await user.click(screen.getByRole('radio', { name: /Private/ }))
    await user.click(screen.getByRole('button', { name: 'Add job' }))
    expect(await screen.findByRole('heading', { name: 'This job was added and has since been deleted' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Enter it by hand' })).toBeInTheDocument()
  })

  it('keeps what was typed and sends the extracted HR contacts in the confirm body', async () => {
    const { user, fake } = await openReview({
      contactEmails: ['careers@acme.example', 'hr@acme.example'],
      contactPhones: ['+91 98765 43210'],
    })
    expect(screen.getByRole('list', { name: 'Added HR emails' })).toHaveTextContent('careers@acme.examplehr@acme.example')
    expect(screen.getByRole('list', { name: 'Added HR phone numbers' })).toHaveTextContent('+91 98765 43210')

    await user.type(screen.getByLabelText('HR phone numbers'), '+1 (415) 555-2671{Enter}')
    await user.click(screen.getByRole('radio', { name: /Private/ }))
    await user.click(screen.getByRole('button', { name: 'Add job' }))

    await screen.findByRole('heading', { name: 'The new job' }, { timeout: 4000 })
    expect(fake.confirms[0]?.body).toMatchObject({
      contactEmails: ['careers@acme.example', 'hr@acme.example'],
      contactPhones: ['+91 98765 43210', '+1 (415) 555-2671'],
    })
  })

  it('goes back to the link form with "Use another link"', async () => {
    const { user, router } = await openReview()
    await user.click(screen.getByRole('button', { name: 'Use another link' }))
    expect(await screen.findByLabelText('Link to the job posting')).toHaveValue('')
    expect(router.state.location.search).toBe('')
  })
})
