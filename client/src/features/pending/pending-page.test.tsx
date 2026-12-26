import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http } from 'msw'
import { toast } from 'sonner'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { advance, LOAD_WAIT, startClock, waitUntil } from '@/test/add-job-helpers'
import { expectNoAxeViolations } from '@/test/axe'
import { fakeAiKeyServer, makeAiKey } from '@/test/ai-key-handlers'
import { meSignedIn } from '@/test/auth-handlers'
import { errorEnvelope, failureMessages, fakeExtractionServer, makeCaptured, makeDraft, makeTask, TASK_ID, type ExtractionOutcome } from '@/test/extraction-handlers'
import { fakePendingServer } from '@/test/pending-handlers'
import { server } from '@/test/msw-server'
import { renderApp } from '@/test/render'

// Rendering the whole page in jsdom, with polling pauses jumped over, can take a few seconds on a busy machine.
vi.setConfig({ testTimeout: 20_000 })

const SLOW = 30_000
const taskId = (n: number) => n.toString(16).padStart(24, '0')

const extensionTask = (overrides: Parameters<typeof makeTask>[0] = {}) =>
  makeTask({ origin: 'EXTENSION', sourceUrl: 'https://www.linkedin.com/feed/update/urn:li:activity:1', captured: makeCaptured(), ...overrides })

const completed = (overrides: Parameters<typeof makeTask>[0] = {}) =>
  extensionTask({ status: 'COMPLETED', stage: 'COMPLETED', extractedData: makeDraft(), ...overrides })

const failed = (overrides: Parameters<typeof makeTask>[0] = {}) =>
  extensionTask({
    status: 'FAILED',
    stage: 'FAILED',
    error: { code: 'RATE_LIMITED', message: failureMessages.RATE_LIMITED ?? '' },
    ...overrides,
  })

function openPending(tasks: Parameters<typeof fakePendingServer>[0], path = '/pending') {
  const fake = fakePendingServer(tasks)
  server.use(meSignedIn(), ...fake.handlers)
  return { fake, ...renderApp(path) }
}

const pendingList = () => screen.findByRole('list', { name: 'Pending posts' }, LOAD_WAIT)
const cards = async () => within(await pendingList()).getAllByRole('listitem')

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('Pending posts page', () => {
  it('is at /pending, titled Pending posts, and sits after My contributions in the menu', async () => {
    const { router } = openPending([])
    expect(await screen.findByRole('heading', { level: 1, name: 'Pending posts' }, LOAD_WAIT)).toBeInTheDocument()
    await waitFor(() => expect(document.title).toBe('Pending posts – JobVault'))
    expect(router.state.location.pathname).toBe('/pending')
    const nav = screen.getByRole('navigation', { name: 'Main' })
    const links = within(nav).getAllByRole('link')
    const labels = links.map((link) => link.textContent?.trim())
    expect(labels.indexOf('Pending posts')).toBe(labels.indexOf('My contributions') + 1)
    expect(within(nav).getByRole('link', { name: 'Pending posts' })).toHaveAttribute('href', '/pending')
  })

  it('leads to the extension, both when nothing was sent yet and above a list', async () => {
    const empty = openPending([])
    await screen.findByText('No pending posts yet', undefined, LOAD_WAIT)
    expect(screen.getByRole('link', { name: 'Get the extension' })).toHaveAttribute('href', '/extension')
    empty.unmount()

    openPending([completed()])
    await pendingList()
    expect(screen.getByRole('link', { name: 'Get the extension' })).toHaveAttribute('href', '/extension')
  })

  it('shows each card state with the right name and actions', async () => {
    const draft = completed({ id: taskId(1) })
    const fromCaptured = completed({
      id: taskId(2),
      extractedData: makeDraft({ title: null, company: null, location: null }),
      captured: makeCaptured({ title: 'Captured Role', company: 'Captured Co', location: 'Pune' }),
    })
    const fromText = completed({
      id: taskId(3),
      extractedData: makeDraft({ title: null, company: null, location: null }),
      captured: makeCaptured({
        title: null,
        company: null,
        location: null,
        text: 'We are hiring React developers with two or more years of experience for our growing team in Bengaluru!',
        author: 'Asha R.',
      }),
    })
    openPending([
      draft,
      fromCaptured,
      fromText,
      extensionTask({ id: taskId(4), status: 'QUEUED', stage: 'QUEUED' }),
      extensionTask({ id: taskId(5), status: 'PROCESSING', stage: 'OPENING_PAGE' }),
      failed({
        id: taskId(6),
        error: { code: 'AI_KEY_REJECTED', message: failureMessages.AI_KEY_REJECTED ?? '' },
      }),
      failed({
        id: taskId(7),
        error: { code: 'NOTHING_EXTRACTED', message: failureMessages.NOTHING_EXTRACTED ?? '' },
      }),
    ])
    const [first, second, third, queued, processing, keyFailed, nothing] = await cards()
    if (!first || !second || !third || !queued || !processing || !keyFailed || !nothing) {
      throw new Error('expected seven cards')
    }

    expect(within(first).getByRole('heading', { level: 2, name: 'Backend Engineer · Acme · Remote' })).toBeInTheDocument()
    expect(within(first).getByRole('link', { name: 'Review' })).toHaveAttribute('href', `/jobs/new?task=${draft.id}`)
    expect(within(first).getByRole('button', { name: 'Remove' })).toBeInTheDocument()
    expect(within(first).queryByText('The text may be incomplete.')).not.toBeInTheDocument()

    expect(within(second).getByRole('heading', { level: 2, name: 'Captured Role · Captured Co · Pune' })).toBeInTheDocument()
    expect(within(second).getByRole('link', { name: 'Review' })).toBeInTheDocument()

    const snippet = 'We are hiring React developers with two or more years of experience for our growing team in Bengaluru!'.slice(0, 80)
    expect(within(third).getByRole('heading', { level: 2 })).toHaveTextContent(`"${snippet}"`)
    expect(within(third).getByRole('heading', { level: 2 })).toHaveTextContent('Post by Asha R.')
    expect(within(third).getByRole('link', { name: 'Review' })).toBeInTheDocument()

    expect(within(queued).getByText('Waiting')).toBeInTheDocument()
    expect(within(queued).queryByRole('link', { name: 'Review' })).not.toBeInTheDocument()
    expect(within(queued).queryByRole('button', { name: 'Remove' })).not.toBeInTheDocument()
    expect(within(processing).getByText('Reading')).toBeInTheDocument()
    expect(within(processing).queryByRole('link', { name: 'Review' })).not.toBeInTheDocument()

    expect(within(keyFailed).getByText(failureMessages.AI_KEY_REJECTED ?? '')).toBeInTheDocument()
    expect(within(keyFailed).getByRole('link', { name: /Profile/ })).toHaveAttribute('href', '/profile')
    expect(within(keyFailed).queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
    expect(within(keyFailed).getByRole('link', { name: 'Enter by hand' })).toHaveAttribute('href', `/jobs/new?task=${taskId(6)}`)
    expect(within(keyFailed).getByRole('button', { name: 'Remove' })).toBeInTheDocument()

    expect(within(nothing).getByText(failureMessages.NOTHING_EXTRACTED ?? '')).toBeInTheDocument()
    expect(within(nothing).queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
    expect(within(nothing).getByRole('link', { name: 'Enter by hand' })).toBeInTheDocument()
  })

  it('tells when the text may be incomplete when the post was cut off', async () => {
    openPending([completed({ captured: makeCaptured({ cutOff: true }) })])
    const [card] = await cards()
    expect(within(card!).getByText('The text may be incomplete.')).toBeInTheDocument()
  })

  it('shows a host when there is no draft or captured name or text', async () => {
    openPending([
      completed({
        sourceUrl: 'https://example.com/jobs/1',
        extractedData: makeDraft({ title: null, company: null, location: null }),
        captured: makeCaptured({ title: null, company: null, location: null, text: '' }),
      }),
    ])
    const [card] = await cards()
    expect(within(card!).getByRole('heading', { level: 2, name: 'example.com' })).toBeInTheDocument()
  })

  it('shows the empty state saying posts from the extension wait here', async () => {
    openPending([])
    expect(await screen.findByRole('heading', { name: 'No pending posts yet' }, LOAD_WAIT)).toBeInTheDocument()
    expect(screen.getByText(/posts sent from the browser extension wait here/i)).toBeInTheDocument()
  })

  it('shows an error state with retry, and loading, pages and pagination', async () => {
    const { fake } = openPending(Array.from({ length: 25 }, (_, index) => completed({ id: taskId(index + 1) })))
    await pendingList()
    expect(screen.getByRole('status')).toHaveTextContent('25 posts')
    expect(screen.getByText('Page 1 of 2')).toBeInTheDocument()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Next' }))
    await waitFor(() => expect(fake.listRequests.at(-1)?.searchParams.get('page')).toBe('2'), LOAD_WAIT)
    expect(await screen.findByText('Page 2 of 2', {}, LOAD_WAIT)).toBeInTheDocument()

    const errorFake = fakePendingServer([completed()])
    server.use(meSignedIn(), http.get('*/api/extractions/pending', () => errorEnvelope(500, 'INTERNAL_SERVER_ERROR', 'Something went wrong')), ...errorFake.handlers)
    renderApp('/pending')
    expect(await screen.findByRole('alert', {}, { timeout: 8000 })).toHaveTextContent("Couldn't load pending posts")
  }, 15_000)

  it('shows a page beyond the end and goes to the first page', async () => {
    const user = userEvent.setup()
    openPending([completed()], '/pending?page=3')
    expect(await screen.findByRole('heading', { name: 'No pending posts on this page' }, LOAD_WAIT)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Go to first page' }))
    expect(await cards()).toHaveLength(1)
  })

  it('shows the website filter above the list, puts repeated site choices in the URL, resets the page and sends them', async () => {
    const user = userEvent.setup()
    const tasks = [
      completed({ id: taskId(1), sourceUrl: 'https://www.linkedin.com/feed/update/urn:li:activity:1' }),
      extensionTask({ id: taskId(2), sourceUrl: 'https://www.naukri.com/job/2', status: 'QUEUED', stage: 'QUEUED' }),
      completed({ id: taskId(3), sourceUrl: 'https://example.com/job/3' }),
    ]
    const { fake, router } = openPending(tasks, '/pending?page=2&site=LINKEDIN')

    const group = await screen.findByRole('group', { name: 'Website' }, LOAD_WAIT)
    expect(within(group).getByRole('button', { name: 'LinkedIn (1)' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(group).getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'false')
    expect(within(group).getByRole('button', { name: 'Naukri (1)' })).toBeInTheDocument()
    expect(within(group).getByRole('button', { name: 'Others (1)' })).toBeInTheDocument()

    await user.click(within(group).getByRole('button', { name: 'Naukri (1)' }))
    await waitFor(() => expect(router.state.location.search).toBe('?site=LINKEDIN&site=NAUKRI'), LOAD_WAIT)
    expect(fake.listRequests.at(-1)?.searchParams.getAll('site')).toEqual(['LINKEDIN', 'NAUKRI'])
    expect(fake.listRequests.at(-1)?.searchParams.get('page')).toBe('1')
    expect(await cards()).toHaveLength(2)

    await user.click(within(group).getByRole('button', { name: 'All' }))
    await waitFor(() => expect(router.state.location.search).toBe(''), LOAD_WAIT)
    expect(fake.listRequests.at(-1)?.searchParams.has('site')).toBe(false)
    expect(await cards()).toHaveLength(3)
  })

  it('shows a different empty state for a website with no posts, ignores unknown sites and offers All', async () => {
    const user = userEvent.setup()
    const tasks = [
      completed({ id: taskId(1), sourceUrl: 'https://www.linkedin.com/feed/update/urn:li:activity:1' }),
    ]
    const { fake, router } = openPending(tasks, '/pending?site=NAUKRI&site=BOGUS')

    expect(await screen.findByRole('heading', { name: 'No pending posts from this website' }, LOAD_WAIT)).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'No pending posts yet' })).not.toBeInTheDocument()
    expect(fake.listRequests.at(-1)?.searchParams.getAll('site')).toEqual(['NAUKRI'])
    const group = screen.getByRole('group', { name: 'Website' })
    expect(within(group).getByRole('button', { name: 'Naukri (0)' })).toHaveAttribute('aria-pressed', 'true')

    await user.click(screen.getByRole('link', { name: 'All' }))
    await waitFor(() => expect(router.state.location.search).toBe(''), LOAD_WAIT)
    expect(await cards()).toHaveLength(1)
    expect(screen.queryByRole('heading', { name: 'No pending posts from this website' })).not.toBeInTheDocument()
  })
})

describe('Pending posts polling and actions', () => {
  it('polls every 4 seconds while a card is unfinished and stops once all are finished', async () => {
    const clock = startClock()
    const id = taskId(1)
    const { fake } = openPending([extensionTask({ id, status: 'QUEUED', stage: 'QUEUED' })])
    await pendingList()
    expect(fake.listRequests).toHaveLength(1)

    await advance(3500)
    expect(fake.listRequests).toHaveLength(1)
    await advance(700)
    await waitUntil(() => expect(fake.listRequests).toHaveLength(2))

    fake.setTask(id, completed({ id }))
    await advance(4000)
    await waitUntil(() => expect(fake.listRequests).toHaveLength(3))
    await advance(12_000)
    expect(fake.listRequests).toHaveLength(3)
    expect(clock).toBeDefined()
  })

  it('does not poll when every card is finished', async () => {
    startClock()
    const { fake } = openPending([completed()])
    await pendingList()
    await advance(12_000)
    expect(fake.listRequests).toHaveLength(1)
  })

  it('retries a failed card through the retry endpoint', async () => {
    const user = userEvent.setup()
    const id = taskId(1)
    const { fake } = openPending([failed({ id })])
    const [card] = await cards()
    await user.click(within(card!).getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(fake.retryRequests).toEqual([id]), LOAD_WAIT)
    await waitFor(async () => expect(within((await cards())[0]!).getByText('Waiting')).toBeInTheDocument(), LOAD_WAIT)
  })

  it('removes a card without asking, shows a toast, and disables the button while running', async () => {
    const user = userEvent.setup()
    const toastSuccess = vi.spyOn(toast, 'success')
    const id = taskId(1)
    let release: () => void = () => undefined
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const { fake } = openPending([completed({ id })])
    fake.gateDismiss(() => gate)
    const [card] = await cards()
    const remove = within(card!).getByRole('button', { name: 'Remove' })

    await user.click(remove)
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(remove).toBeDisabled()
    await waitFor(() => expect(fake.dismissRequests).toEqual([id]))

    await act(async () => {
      release()
      await Promise.resolve()
    })
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Post removed'))
    await waitFor(() => expect(screen.queryByRole('list', { name: 'Pending posts' })).not.toBeInTheDocument())
    expect(await screen.findByRole('heading', { name: 'No pending posts yet' })).toBeInTheDocument()
  })

  it('shows a toast when removing fails', async () => {
    const user = userEvent.setup()
    const toastError = vi.spyOn(toast, 'error')
    const id = taskId(1)
    const { fake } = openPending([completed({ id })])
    fake.refuseDismiss(id)
    const [card] = await cards()
    await user.click(within(card!).getByRole('button', { name: 'Remove' }))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("Couldn't remove this post", expect.anything()))
    expect(await cards()).toHaveLength(1)
  })

  it('finds no automated accessibility violations', async () => {
    openPending([
      completed({ id: taskId(1) }),
      extensionTask({ id: taskId(2), status: 'PROCESSING', stage: 'OPENING_PAGE' }),
      failed({ id: taskId(3) }),
    ])
    await pendingList()
    await expectNoAxeViolations()
  }, SLOW)
})

describe('Pending posts review and manual entry', () => {
  function openTask(task: Parameters<typeof makeTask>[0], forcedOutcome?: ExtractionOutcome) {
    const seeded = makeTask(task)
    const outcome =
      forcedOutcome ??
      (seeded.status === 'COMPLETED' && seeded.extractedData
        ? ({ kind: 'completed', data: seeded.extractedData } as const)
        : seeded.status === 'FAILED' && seeded.error
          ? ({ kind: 'failed', code: seeded.error.code } as const)
          : undefined)
    const fake = fakeExtractionServer(outcome ? { outcome } : {})
    fake.seed(seeded)
    const pending = fakePendingServer([seeded])
    server.use(meSignedIn(), ...fakeAiKeyServer(makeAiKey()).handlers, ...pending.handlers, ...fake.handlers)
    return { fake: { extraction: fake, pending }, ...renderApp(`/jobs/new?task=${seeded.id}`) }
  }

  it('reviews a post without a link: empty required field with a hint, sent only when needed', async () => {
    const user = userEvent.setup()
    const { fake, router } = openTask({
      origin: 'EXTENSION',
      audience: 'PUBLIC',
      sourceUrl: null,
      status: 'COMPLETED',
      stage: 'COMPLETED',
      extractedData: makeDraft(),
      captured: makeCaptured(),
    })
    expect(await screen.findByRole('heading', { name: 'Check the details' }, LOAD_WAIT)).toBeInTheDocument()
    expect(screen.getByLabelText(/Original posting/)).toHaveValue('')
    expect(screen.getByText('No link was found for this post. Paste one.')).toBeInTheDocument()
    await user.click(screen.getByRole('radio', { name: /Private/ }))
    await user.click(screen.getByRole('button', { name: 'Add job' }))
    expect(await screen.findByText('Original posting is required')).toBeInTheDocument()
    expect(fake.extraction.confirms).toHaveLength(0)

    await user.type(screen.getByLabelText(/Original posting/), 'https://jobs.example.com/post')
    await user.click(screen.getByRole('button', { name: 'Add job' }))
    await screen.findByRole('heading', { level: 1, name: 'Pending posts' }, LOAD_WAIT)
    expect(fake.extraction.confirms).toHaveLength(1)
    expect(fake.extraction.confirms[0]?.body).toMatchObject({ sourceUrl: 'https://jobs.example.com/post', visibility: 'PRIVATE' })
    expect(router.state.location.pathname).toBe('/pending')
  })

  it('fills the empty posting field with the draft applicationUrl when the post had no link', async () => {
    openTask({
      origin: 'EXTENSION',
      audience: 'PUBLIC',
      sourceUrl: null,
      status: 'COMPLETED',
      stage: 'COMPLETED',
      extractedData: makeDraft({ applicationUrl: 'https://acme.example/apply' }),
      captured: makeCaptured(),
    })
    expect(await screen.findByLabelText(/Original posting/, undefined, LOAD_WAIT)).toHaveValue('https://acme.example/apply')
  })

  it('offers only Private and chooses it for a LIMITED post, with the reason', async () => {
    const user = userEvent.setup()
    const { fake } = openTask({
      origin: 'EXTENSION',
      audience: 'LIMITED',
      status: 'COMPLETED',
      stage: 'COMPLETED',
      extractedData: makeDraft(),
      captured: makeCaptured(),
    })
    expect(await screen.findByRole('heading', { name: 'Check the details' }, LOAD_WAIT)).toBeInTheDocument()
    expect(screen.getByText('This post is not public on LinkedIn, so only you can keep it.')).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /Private/ })).toBeChecked()
    expect(screen.queryByRole('radio', { name: /Public/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('radio', { name: /Community/ })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Add job' }))
    await screen.findByRole('heading', { level: 1, name: 'Pending posts' }, LOAD_WAIT)
    expect(fake.extraction.confirms[0]?.body).toMatchObject({ visibility: 'PRIVATE' })
  })

  it('asks the person to check that an UNKNOWN post is public, keeping every visibility', async () => {
    openTask({
      origin: 'EXTENSION',
      audience: 'UNKNOWN',
      status: 'COMPLETED',
      stage: 'COMPLETED',
      extractedData: makeDraft(),
      captured: makeCaptured({ kind: 'POST' }),
    })
    expect(await screen.findByText('Check that this post is public before you share it.', undefined, LOAD_WAIT)).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /Public/ })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /Private/ })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /Community/ })).toBeInTheDocument()
  })

  it('offers Back to Pending posts as the second button, and goes back to /pending', async () => {
    const user = userEvent.setup()
    const { router } = openTask({
      origin: 'EXTENSION',
      audience: 'PUBLIC',
      status: 'COMPLETED',
      stage: 'COMPLETED',
      extractedData: makeDraft(),
      captured: makeCaptured(),
    })
    await screen.findByRole('heading', { name: 'Check the details' }, LOAD_WAIT)
    expect(screen.queryByRole('button', { name: 'Use another link' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Back to Pending posts' }))
    expect(router.state.location.pathname).toBe('/pending')
  })

  it('fills the manual form with the captured values, follows the LIMITED rule, dismisses after saving and returns to pending', async () => {
    const user = userEvent.setup()
    const toastSuccess = vi.spyOn(toast, 'success')
    const task = makeTask({
      id: TASK_ID,
      origin: 'EXTENSION',
      audience: 'LIMITED',
      status: 'FAILED',
      stage: 'FAILED',
      error: { code: 'RATE_LIMITED', message: failureMessages.RATE_LIMITED ?? '' },
      captured: makeCaptured({ title: 'Captured Role', company: 'Captured Co', location: 'Pune', text: 'Captured text.' }),
    })
    const fake = fakeExtractionServer({ outcome: { kind: 'failed', code: 'RATE_LIMITED' } })
    fake.seed(task)
    const pending = fakePendingServer([task])
    server.use(meSignedIn(), ...fakeAiKeyServer(makeAiKey()).handlers, ...pending.handlers, ...fake.handlers)
    const { router } = renderApp(`/jobs/new?task=${task.id}`)

    expect(await screen.findByRole('heading', { name: 'Enter a job by hand' }, LOAD_WAIT)).toBeInTheDocument()
    expect(screen.getByLabelText(/Job title/)).toHaveValue('Captured Role')
    expect(screen.getByLabelText(/^Company/)).toHaveValue('Captured Co')
    expect(screen.getByLabelText('Place')).toHaveValue('Pune')
    expect(screen.getByLabelText('Description')).toHaveValue('Captured text.')
    expect(screen.getByText('This post is not public on LinkedIn, so only you can keep it.')).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /Private/ })).toBeChecked()
    expect(screen.queryByRole('radio', { name: /Public/ })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Back to Pending posts' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Add job' }))
    await screen.findByRole('heading', { level: 1, name: 'Pending posts' }, LOAD_WAIT)
    expect(fake.created).toHaveLength(1)
    expect(fake.created[0]).toMatchObject({
      title: 'Captured Role',
      company: 'Captured Co',
      location: 'Pune',
      description: 'Captured text.',
      sourceUrl: task.sourceUrl,
      visibility: 'PRIVATE',
    })
    expect(pending.dismissRequests).toEqual([task.id])
    expect(toastSuccess).toHaveBeenCalledWith('Job added')
    expect(router.state.location.pathname).toBe('/pending')
  })

  it('still keeps the added job when dismissing fails after saving by hand', async () => {
    const user = userEvent.setup()
    const toastSuccess = vi.spyOn(toast, 'success')
    const task = makeTask({
      origin: 'EXTENSION',
      audience: 'PUBLIC',
      status: 'FAILED',
      stage: 'FAILED',
      error: { code: 'NOTHING_EXTRACTED', message: failureMessages.NOTHING_EXTRACTED ?? '' },
      captured: makeCaptured({ title: 'Captured Role', company: 'Captured Co', location: 'Pune', text: 'Captured text.' }),
    })
    const fake = fakeExtractionServer({ outcome: { kind: 'failed', code: 'NOTHING_EXTRACTED' } })
    fake.seed(task)
    const pending = fakePendingServer([task])
    pending.refuseDismiss(task.id)
    server.use(meSignedIn(), ...fakeAiKeyServer(makeAiKey()).handlers, ...pending.handlers, ...fake.handlers)
    const { router } = renderApp(`/jobs/new?task=${task.id}`)
    await screen.findByRole('heading', { name: 'Enter a job by hand' }, LOAD_WAIT)
    await user.click(screen.getByRole('radio', { name: /Private/ }))
    await user.click(screen.getByRole('button', { name: 'Add job' }))

    await screen.findByRole('heading', { level: 1, name: 'Pending posts' }, LOAD_WAIT)
    expect(fake.created).toHaveLength(1)
    expect(pending.dismissRequests).toEqual([task.id])
    expect(toastSuccess).toHaveBeenCalledWith('Job added')
    expect(router.state.location.pathname).toBe('/pending')
  })

  it('sends Try again on an extension task to the retry endpoint', async () => {
    const user = userEvent.setup()
    const task = failed({ id: TASK_ID, error: { code: 'RATE_LIMITED', message: failureMessages.RATE_LIMITED ?? '' } })
    const fake = fakeExtractionServer({ outcome: { kind: 'failed', code: 'RATE_LIMITED' } })
    fake.seed(task)
    const pending = fakePendingServer([task])
    server.use(meSignedIn(), ...fakeAiKeyServer(makeAiKey()).handlers, ...pending.handlers, ...fake.handlers)
    renderApp(`/jobs/new?task=${task.id}`)
    const retry = await screen.findByRole('button', { name: 'Try again' }, LOAD_WAIT)
    await user.click(retry)

    await waitFor(() => expect(pending.retryRequests).toEqual([task.id]), LOAD_WAIT)
    expect(fake.submitted).toEqual([])
    expect(await screen.findByRole('list', { name: 'Steps' }, LOAD_WAIT)).toBeInTheDocument()
  })

  it('shows no note about checking visibility for a LINK task', async () => {
    openTask({
      origin: 'LINK',
      audience: 'UNKNOWN',
      status: 'COMPLETED',
      stage: 'COMPLETED',
      extractedData: makeDraft(),
      captured: null,
    })
    await screen.findByRole('heading', { name: 'Check the details' }, LOAD_WAIT)
    expect(screen.queryByText(/Check that this post is public/)).not.toBeInTheDocument()
    expect(screen.queryByText('No link was found for this post. Paste one.')).not.toBeInTheDocument()
  })
})
