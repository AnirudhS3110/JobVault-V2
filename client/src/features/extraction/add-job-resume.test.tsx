import { screen } from '@testing-library/react'
import { http } from 'msw'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { advance, openAddJob, reviewForm, startClock, waitUntil } from '@/test/add-job-helpers'
import { errorEnvelope, failureMessages, makeDraft, makeTask, NEW_JOB_ID, TASK_ID } from '@/test/extraction-handlers'
import { server } from '@/test/msw-server'

// Rendering the whole page in jsdom, with polling pauses jumped over, can take a few seconds on a busy machine.
vi.setConfig({ testTimeout: 20_000 })

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const TASK_URL = `/jobs/new?task=${TASK_ID}`
const STUCK = Array.from({ length: 80 }, () => ({ status: 'PROCESSING' as const, stage: 'OPENING_PAGE' }))
const completedTask = (extra: Parameters<typeof makeTask>[0] = {}) =>
  makeTask({ status: 'COMPLETED', stage: 'COMPLETED', extractedData: makeDraft(), ...extra })

describe('Add job: a reload picks the task up again', () => {
  it('a running task shows its step and carries on to the draft', async () => {
    startClock()
    openAddJob(TASK_URL, {}, (fake) => fake.seed(makeTask({ status: 'PROCESSING', stage: 'OPENING_PAGE' }), 2))
    expect(await screen.findByRole('list', { name: 'Steps' }, { timeout: 4000 })).toBeInTheDocument()
    await waitUntil(() => expect(screen.getByRole('listitem', { current: 'step' })).toHaveTextContent('Opening the page'))
    await advance(2000)
    await advance(2000)
    await advance(2000)
    await reviewForm()
  })

  it('a finished task shows the draft', async () => {
    startClock()
    openAddJob(TASK_URL, {}, (fake) => fake.seed(completedTask()))
    await reviewForm()
    expect(screen.getByLabelText(/Job title/)).toHaveValue('Backend Engineer')
    expect(screen.getByLabelText(/Original posting/)).toHaveValue('https://careers.example.com/jobs/backend-engineer')
  })

  it('a failed task shows why, above the form with its link', async () => {
    startClock()
    openAddJob(TASK_URL, { outcome: { kind: 'failed', code: 'ACCESS_RESTRICTED' } }, (fake) =>
      fake.seed(makeTask({ status: 'FAILED', stage: 'FAILED', error: { code: 'ACCESS_RESTRICTED', message: failureMessages.ACCESS_RESTRICTED ?? '' } })),
    )
    expect(await screen.findByText(failureMessages.ACCESS_RESTRICTED ?? '', undefined, { timeout: 4000 })).toBeInTheDocument()
    expect(screen.getByLabelText(/Original posting/)).toHaveValue('https://careers.example.com/jobs/backend-engineer')
  })

  it('a draft that was already saved leads to its job, not to a second form', async () => {
    startClock()
    openAddJob(TASK_URL, {}, (fake) => fake.seed(completedTask({ jobId: NEW_JOB_ID })))
    const link = await screen.findByRole('link', { name: 'View job' }, { timeout: 4000 })
    expect(link).toHaveAttribute('href', `/jobs/${NEW_JOB_ID}`)
    expect(screen.queryByLabelText(/Job title/)).not.toBeInTheDocument()
  })

  it('a task that is gone (404) says the draft has expired and offers a fresh start', async () => {
    const user = startClock()
    openAddJob(TASK_URL)
    expect(await screen.findByRole('heading', { name: 'This draft has expired' }, { timeout: 4000 })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Start again' }))
    expect(await screen.findByLabelText('Link to the job posting')).toBeInTheDocument()
  })

  it('an address that is not a task id is never requested', async () => {
    startClock()
    const { fake } = openAddJob('/jobs/new?task=not-an-id')
    expect(await screen.findByRole('heading', { name: 'This draft has expired' }, { timeout: 4000 })).toBeInTheDocument()
    await advance(10_000)
    expect(fake.pollRequests).toHaveLength(0)
  })

  it('a first check that fails shows an error with a way to retry', async () => {
    const user = startClock()
    openAddJob(TASK_URL, {}, (fake) => fake.seed(completedTask()))
    server.use(http.get('*/api/extractions/:id', () => errorEnvelope(500, 'INTERNAL_SERVER_ERROR', 'Something went wrong'), { once: true }))
    server.use(http.get('*/api/extractions/:id', () => errorEnvelope(500, 'INTERNAL_SERVER_ERROR', 'Something went wrong'), { once: true }))
    server.use(http.get('*/api/extractions/:id', () => errorEnvelope(500, 'INTERNAL_SERVER_ERROR', 'Something went wrong'), { once: true }))
    await advance(3500)
    expect(await screen.findByRole('heading', { name: "Couldn't check on the posting" }, { timeout: 4000 })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    await reviewForm()
  })
})

describe('Add job: polling', () => {
  it('checks every 2 seconds, then a little less often, and never more than 5 seconds apart', async () => {
    startClock()
    const { fake } = openAddJob(TASK_URL, { script: STUCK, outcome: { kind: 'failed', code: 'TASK_TIMEOUT' } }, (f) => f.seed(makeTask({ status: 'PROCESSING', stage: 'OPENING_PAGE' }), 0))
    await waitUntil(() => expect(fake.pollRequests).toHaveLength(1))

    await advance(1900)
    expect(fake.pollRequests).toHaveLength(1)
    await advance(200)
    expect(fake.pollRequests).toHaveLength(2)

    // Nine more answers at the base pace.
    for (let i = 0; i < 8; i += 1) await advance(2000)
    expect(fake.pollRequests).toHaveLength(10)

    // After ten answers the pause is 2.5 s.
    await advance(2300)
    expect(fake.pollRequests).toHaveLength(10)
    await advance(300)
    expect(fake.pollRequests).toHaveLength(11)

    // And it stays at or under 5 s however long it goes on.
    for (let i = 0; i < 8; i += 1) await advance(5000)
    const before = fake.pollRequests.length
    await advance(5000)
    expect(fake.pollRequests.length).toBeGreaterThan(before)
  })

  it('stops as soon as the task finishes', async () => {
    startClock()
    const { fake } = openAddJob(TASK_URL, { script: [] }, (f) => f.seed(makeTask({ status: 'PROCESSING', stage: 'OPENING_PAGE' }), 0))
    await reviewForm()
    const count = fake.pollRequests.length
    await advance(120_000)
    expect(fake.pollRequests).toHaveLength(count)
  })

  it('stops when the page is left', async () => {
    startClock()
    const { fake, unmount } = openAddJob(TASK_URL, { script: STUCK }, (f) => f.seed(makeTask({ status: 'PROCESSING', stage: 'OPENING_PAGE' }), 0))
    await waitUntil(() => expect(fake.pollRequests.length).toBeGreaterThanOrEqual(1))
    await advance(4100)
    const count = fake.pollRequests.length
    expect(count).toBeGreaterThanOrEqual(2)
    unmount()
    await advance(60_000)
    expect(fake.pollRequests).toHaveLength(count)
  })

  it('keeps going when one check fails, says so, and recovers by itself', async () => {
    startClock()
    const { fake } = openAddJob(TASK_URL, { script: STUCK }, (f) => f.seed(makeTask({ status: 'PROCESSING', stage: 'OPENING_PAGE' }), 0))
    await screen.findByRole('list', { name: 'Steps' }, { timeout: 4000 })
    const answeredBefore = fake.pollRequests.length
    for (let i = 0; i < 3; i += 1) {
      server.use(http.get('*/api/extractions/:id', () => errorEnvelope(500, 'INTERNAL_SERVER_ERROR', 'Something went wrong'), { once: true }))
    }
    await advance(2100)
    await advance(1100)
    await advance(2100)
    expect(await screen.findByRole('alert', undefined, { timeout: 4000 })).toHaveTextContent("couldn't reach JobVault")
    expect(screen.getByRole('list', { name: 'Steps' })).toBeInTheDocument()

    await advance(5000)
    await waitUntil(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
    expect(fake.pollRequests.length).toBeGreaterThan(answeredBefore)
  })
})
