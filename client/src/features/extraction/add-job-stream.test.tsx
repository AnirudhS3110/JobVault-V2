import { screen } from '@testing-library/react'
import { delay, http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { advance, openAddJob, reviewForm, startClock, waitUntil } from '@/test/add-job-helpers'
import { makeDraft, makeTask, TASK_ID } from '@/test/extraction-handlers'
import { FakeEventSource, installFakeEventSource } from '@/test/fake-event-source'
import { server } from '@/test/msw-server'

// Rendering the whole page in jsdom, with polling pauses jumped over, can take a few seconds on a busy machine.
vi.setConfig({ testTimeout: 20_000 })

beforeEach(() => {
  installFakeEventSource()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const TASK_URL = `/jobs/new?task=${TASK_ID}`
const STUCK = Array.from({ length: 80 }, () => ({ status: 'PROCESSING' as const, stage: 'OPENING_PAGE' }))
const running = makeTask({ status: 'PROCESSING', stage: 'OPENING_PAGE' })
const completed = makeTask({ status: 'COMPLETED', stage: 'COMPLETED', extractedData: makeDraft() })

/** Opens a running task and waits for its stream. */
async function openRunning() {
  startClock()
  const view = openAddJob(TASK_URL, { script: STUCK }, (fake) => fake.seed(running, 0))
  await waitUntil(() => expect(FakeEventSource.opened).toHaveLength(1))
  const stream = FakeEventSource.opened[0]
  if (!stream) throw new Error('no stream')
  return { ...view, stream }
}

describe('Add job: pushed progress', () => {
  it('shows each pushed stage and the finished draft without asking again', async () => {
    const { fake, stream } = await openRunning()
    expect(stream.url).toBe(`/api/extractions/${TASK_ID}/events`)
    expect(stream.withCredentials).toBe(true)
    stream.connect()
    const asked = fake.pollRequests.length

    stream.send({ ...running, stage: 'NORMALIZING' })
    await waitUntil(() => expect(screen.getByRole('listitem', { current: 'step' })).not.toHaveTextContent('Opening the page'))

    stream.send(completed)
    await reviewForm()
    expect(stream.closed).toBe(true)
    await advance(60_000)
    expect(fake.pollRequests).toHaveLength(asked)
    expect(FakeEventSource.opened).toHaveLength(1)
  })

  it('checks only every 30 seconds while the stream is live', async () => {
    const { fake, stream } = await openRunning()
    stream.connect()
    const asked = fake.pollRequests.length
    await advance(28_000)
    expect(fake.pollRequests).toHaveLength(asked)
    await advance(3000)
    expect(fake.pollRequests).toHaveLength(asked + 1)
  })

  it('goes back to polling when the stream drops, and slows down when it returns', async () => {
    const { fake, stream } = await openRunning()
    stream.connect()
    stream.fail()
    const asked = fake.pollRequests.length
    await advance(2100)
    expect(fake.pollRequests).toHaveLength(asked + 1)

    stream.connect()
    await advance(20_000)
    expect(fake.pollRequests).toHaveLength(asked + 1)
  })

  it('polls as before when the stream never opens', async () => {
    const { fake } = await openRunning()
    const asked = fake.pollRequests.length
    await advance(2100)
    expect(fake.pollRequests).toHaveLength(asked + 1)
  })

  it.each(['not json', '{"task":{"id":1}}'])('drops a stream that sends %s and polls instead', async (data) => {
    const { fake, stream } = await openRunning()
    stream.connect()
    stream.sendRaw(data)
    expect(stream.closed).toBe(true)
    const asked = fake.pollRequests.length
    await advance(2100)
    expect(fake.pollRequests).toHaveLength(asked + 1)
  })

  it('an older answer that arrives late does not replace a pushed one', async () => {
    const { stream } = await openRunning()
    let asked = false
    server.use(
      http.get('*/api/extractions/:id', async () => {
        asked = true
        await delay(1000)
        return HttpResponse.json({ success: true, data: { task: running } })
      }),
    )
    await advance(2100)
    await waitUntil(() => expect(asked).toBe(true))

    stream.send(completed)
    await reviewForm()
    await advance(3000)
    expect(screen.getByRole('heading', { name: 'Check the details' })).toBeInTheDocument()
  })

  it('closes the stream when the page is left', async () => {
    const { stream, unmount } = await openRunning()
    unmount()
    expect(stream.closed).toBe(true)
  })

  it('opens no stream for a task that is already finished', async () => {
    openAddJob(TASK_URL, { script: [] }, (fake) => fake.seed(completed))
    await reviewForm()
    expect(FakeEventSource.opened).toHaveLength(0)
  })
})
