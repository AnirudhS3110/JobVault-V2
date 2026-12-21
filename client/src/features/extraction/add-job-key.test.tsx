import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LINKS_UNAVAILABLE } from '@/features/extraction/extraction-copy'
import { advance, LOAD_WAIT, openAddJob, startClock, submitLink, waitUntil } from '@/test/add-job-helpers'
import { aiKeyUnavailable, fakeAiKeyServer, makeAiKey } from '@/test/ai-key-handlers'
import { errorEnvelope, failureMessages, makeDraft, makeTask, PAGE_URL, TASK_ID } from '@/test/extraction-handlers'
import { server } from '@/test/msw-server'

// Rendering the whole page in jsdom, with polling pauses jumped over, can take a few seconds on a busy machine.
vi.setConfig({ testTimeout: 20_000 })

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const KEY = 'fake-gemini-key-000000009z8y'
const LINK_LABEL = 'Link to the job posting'
const keyField = () => screen.findByLabelText('Gemini API key', undefined, LOAD_WAIT)
const enterByHand = () => screen.getByRole('button', { name: 'Enter it by hand' })

type User = ReturnType<typeof startClock>

async function saveKey(user: User) {
  await user.type(await keyField(), KEY)
  await user.click(screen.getByRole('button', { name: 'Save key' }))
}

describe('Add job: the link step and the Gemini key', () => {
  it('shows the link box and no key card when a working key is saved', async () => {
    openAddJob()

    expect(await screen.findByLabelText(LINK_LABEL, undefined, LOAD_WAIT)).toBeInTheDocument()
    expect(screen.queryByLabelText('Gemini API key')).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Add your Gemini key to read job links' })).not.toBeInTheDocument()
  })

  it('shows the key card and "Enter it by hand" instead of the link box when there is no key', async () => {
    openAddJob('/jobs/new', {}, undefined, fakeAiKeyServer(null).handlers)

    expect(await screen.findByRole('heading', { name: 'Add your Gemini key to read job links' }, LOAD_WAIT)).toBeInTheDocument()
    expect(screen.getByText('Reading a link uses your own Gemini API key. You can also enter the job yourself.')).toBeInTheDocument()
    expect(enterByHand()).toBeInTheDocument()
    expect(screen.queryByLabelText(LINK_LABEL)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Read the posting' })).not.toBeInTheDocument()
  })

  it('shows the same card, with its own title, for a key Google refused', async () => {
    openAddJob('/jobs/new', {}, undefined, fakeAiKeyServer(makeAiKey({ status: 'REJECTED' })).handlers)

    expect(await screen.findByRole('heading', { name: 'Google refused your Gemini API key' }, LOAD_WAIT)).toBeInTheDocument()
    expect(enterByHand()).toBeInTheDocument()
    expect(screen.queryByLabelText(LINK_LABEL)).not.toBeInTheDocument()
  })

  it('swaps the card for the link box once a key is saved, without a reload', async () => {
    const user = startClock()
    openAddJob('/jobs/new', {}, undefined, fakeAiKeyServer(null).handlers)
    await saveKey(user)

    expect(await screen.findByLabelText(LINK_LABEL, undefined, LOAD_WAIT)).toBeInTheDocument()
    expect(screen.queryByLabelText('Gemini API key')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Read the posting' })).toBeEnabled()
  })

  it('says reading links is not available on this server, and keeps entering by hand', async () => {
    openAddJob('/jobs/new', {}, undefined, [aiKeyUnavailable])

    expect(await screen.findByText(LINKS_UNAVAILABLE, undefined, LOAD_WAIT)).toBeInTheDocument()
    expect(LINKS_UNAVAILABLE).toBe('Reading links is not available on this server. Enter the job by hand.')
    expect(enterByHand()).toBeInTheDocument()
    expect(screen.queryByLabelText(LINK_LABEL)).not.toBeInTheDocument()
  })

  it('shows a loading skeleton, and neither the box nor the card, while the key state loads', async () => {
    let release: () => void = () => undefined
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    openAddJob('/jobs/new', {}, undefined, [
      http.get('*/api/ai-key', async () => {
        await gate
        return HttpResponse.json({ success: true, data: { available: true, key: makeAiKey() } })
      }),
    ])

    expect(await screen.findByText('Checking for your Gemini key…', undefined, LOAD_WAIT)).toBeInTheDocument()
    expect(screen.queryByLabelText(LINK_LABEL)).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Gemini API key')).not.toBeInTheDocument()

    release()
    expect(await screen.findByLabelText(LINK_LABEL, undefined, LOAD_WAIT)).toBeInTheDocument()
  })

  it('shows the link box when the key state cannot be loaded, because the server decides anyway', async () => {
    openAddJob('/jobs/new', {}, undefined, [http.get('*/api/ai-key', () => HttpResponse.json({ success: false, error: { code: 'X', message: 'x' } }, { status: 400 }))])

    expect(await screen.findByLabelText(LINK_LABEL, undefined, LOAD_WAIT)).toBeInTheDocument()
    expect(screen.queryByLabelText('Gemini API key')).not.toBeInTheDocument()
  })

  it.each([
    ['there is no key', fakeAiKeyServer(null).handlers],
    ['the key was refused', fakeAiKeyServer(makeAiKey({ status: 'REJECTED' })).handlers],
    ['the server cannot store keys', [aiKeyUnavailable]],
    ['the key state cannot be loaded', [http.get('*/api/ai-key', () => HttpResponse.json({ success: false, error: { code: 'X', message: 'x' } }, { status: 400 }))]],
    ['a working key is saved', fakeAiKeyServer(makeAiKey()).handlers],
  ])('"Enter it by hand" opens the manual form when %s', async (_name, handlers) => {
    const user = startClock()
    const { router } = openAddJob('/jobs/new', {}, undefined, handlers)
    await user.click(await screen.findByRole('button', { name: 'Enter it by hand' }, LOAD_WAIT))

    expect(await screen.findByRole('heading', { name: 'Enter a job by hand' }, LOAD_WAIT)).toBeInTheDocument()
    expect(router.state.location.search).toBe('?mode=manual')
  })

  it('does not offer to read a draft again with AI, or to add a key, on a draft with gaps', async () => {
    const data = makeDraft({ company: null })
    openAddJob(
      `/jobs/new?task=${TASK_ID}`,
      { outcome: { kind: 'completed', data } },
      (fake) => fake.seed(makeTask({ status: 'COMPLETED', stage: 'COMPLETED', extractedData: data })),
      fakeAiKeyServer(null).handlers,
    )
    await screen.findByRole('heading', { name: 'Check the details' }, LOAD_WAIT)

    expect(screen.getByText(/We couldn't find: Company/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Read again/ })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Gemini API key')).not.toBeInTheDocument()
  })
})

describe('Add job: a link refused for want of a key (409)', () => {
  it('shows the key card, not an error, and keeps the typed link for after the key is saved', async () => {
    const user = startClock()
    const keys = fakeAiKeyServer(makeAiKey())
    const { fake } = openAddJob('/jobs/new', {}, undefined, keys.handlers)
    await screen.findByLabelText(LINK_LABEL, undefined, LOAD_WAIT)
    // The key was removed elsewhere after this page loaded: the server says so on submit.
    server.use(http.post('*/api/extractions', () => errorEnvelope(409, 'AI_KEY_REQUIRED', failureMessages.AI_KEY_REQUIRED ?? ''), { once: true }))
    await submitLink(user, PAGE_URL)

    expect(await screen.findByRole('heading', { name: 'Add your Gemini key to read job links' }, LOAD_WAIT)).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByText(failureMessages.AI_KEY_REQUIRED ?? '')).not.toBeInTheDocument()
    expect(screen.queryByLabelText(LINK_LABEL)).not.toBeInTheDocument()
    expect(fake.submitted).toEqual([])

    await saveKey(user)
    expect(await screen.findByLabelText(LINK_LABEL, undefined, LOAD_WAIT)).toHaveValue(PAGE_URL)
    expect(keys.saved).toEqual([KEY])

    await user.click(screen.getByRole('button', { name: 'Read the posting' }))
    await waitUntil(() => expect(fake.submitted).toEqual([PAGE_URL]))
  })

  it('shows the key card when the key state could not be loaded and the link is refused, then restores the link after saving', async () => {
    const user = startClock()
    const keys = fakeAiKeyServer(null)
    const failedGet = http.get('*/api/ai-key', () => HttpResponse.json({ success: false, error: { code: 'X', message: 'x' } }, { status: 400 }))
    const { fake } = openAddJob('/jobs/new', {}, undefined, [failedGet, ...keys.handlers])
    await screen.findByLabelText(LINK_LABEL, undefined, LOAD_WAIT)
    server.use(http.post('*/api/extractions', () => errorEnvelope(409, 'AI_KEY_REQUIRED', failureMessages.AI_KEY_REQUIRED ?? ''), { once: true }))
    await submitLink(user, PAGE_URL)

    expect(await screen.findByRole('heading', { name: 'Add your Gemini key to read job links' }, LOAD_WAIT)).toBeInTheDocument()
    expect(screen.queryByLabelText(LINK_LABEL)).not.toBeInTheDocument()
    expect(fake.submitted).toEqual([])

    await saveKey(user)
    expect(await screen.findByLabelText(LINK_LABEL, undefined, LOAD_WAIT)).toHaveValue(PAGE_URL)
    expect(keys.saved).toEqual([KEY])
  })

  it('keeps a link that was typed but not yet submitted when the key goes away', async () => {
    const user = startClock()
    const { queryClient } = openAddJob()
    await user.type(await screen.findByLabelText(LINK_LABEL, undefined, LOAD_WAIT), PAGE_URL)
    // Another tab removed the key; this page looks again.
    server.use(...fakeAiKeyServer(null).handlers)
    await queryClient.invalidateQueries()
    await screen.findByRole('heading', { name: 'Add your Gemini key to read job links' }, LOAD_WAIT)

    await saveKey(user)
    expect(await screen.findByLabelText(LINK_LABEL, undefined, LOAD_WAIT)).toHaveValue(PAGE_URL)
  })
})

function openFailed(code: string, handlers: Parameters<typeof openAddJob>[3], outcomeCode = code) {
  return openAddJob(
    `/jobs/new?task=${TASK_ID}`,
    { outcome: { kind: 'failed', code: outcomeCode } },
    (fake) => fake.seed(makeTask({ status: 'FAILED', stage: 'FAILED', error: { code, message: failureMessages[code] ?? '' } })),
    handlers,
  )
}

describe('Add job: a task that failed for want of a working key', () => {
  it.each([
    ['AI_KEY_MISSING', null, 'Add your Gemini key to read job links'],
    ['AI_KEY_REJECTED', makeAiKey({ status: 'REJECTED' }), 'Google refused your Gemini API key'],
  ])('%s: shows the sentence, the key card and the form, but no "Try again"', async (code, key, cardTitle) => {
    openFailed(code, fakeAiKeyServer(key).handlers)

    expect(await screen.findByText(failureMessages[code] ?? '', undefined, LOAD_WAIT)).toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: cardTitle }, LOAD_WAIT)).toBeInTheDocument()
    expect(await keyField()).toBeInTheDocument()
    expect(screen.getByLabelText(/Original posting/)).toHaveValue(PAGE_URL)
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
  })

  it('offers "Try again" once a key is saved, and it reads the same link again', async () => {
    const user = startClock()
    const { fake } = openFailed('AI_KEY_MISSING', fakeAiKeyServer(null).handlers)
    await keyField()
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()

    await saveKey(user)
    await user.click(await screen.findByRole('button', { name: 'Try again' }, LOAD_WAIT))

    await waitUntil(() => expect(fake.submitted).toEqual([PAGE_URL]))
    expect(screen.queryByLabelText('Gemini API key')).not.toBeInTheDocument()
  })

  it('offers "Try again" at once, with no card, when a working key is already saved', async () => {
    openFailed('AI_KEY_MISSING', fakeAiKeyServer(makeAiKey()).handlers)

    expect(await screen.findByRole('button', { name: 'Try again' }, LOAD_WAIT)).toBeInTheDocument()
    expect(screen.queryByLabelText('Gemini API key')).not.toBeInTheDocument()
  })

  it('offers no "Try again" and no card when the server cannot store keys', async () => {
    startClock()
    openFailed('AI_KEY_MISSING', [aiKeyUnavailable])

    await screen.findByText(failureMessages.AI_KEY_MISSING ?? '', undefined, LOAD_WAIT)
    await advance(100)
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Gemini API key')).not.toBeInTheDocument()
  })

  it('keeps what was typed in the form when the key is saved and when everything is looked at again', async () => {
    const user = userEvent.setup()
    const { queryClient, fake } = openFailed('AI_KEY_MISSING', fakeAiKeyServer(null).handlers)
    await user.type(await screen.findByLabelText(/Job title/, undefined, LOAD_WAIT), 'Data Analyst')
    await user.type(screen.getByLabelText(/^Company/), 'Initech')
    await user.clear(screen.getByLabelText(/Original posting/))
    await user.type(screen.getByLabelText(/Original posting/), 'https://example.com/other')

    await saveKey(user)
    await screen.findByRole('button', { name: 'Try again' }, LOAD_WAIT)
    const polled = fake.pollRequests.length
    await queryClient.invalidateQueries()
    await waitFor(() => expect(fake.pollRequests.length).toBeGreaterThan(polled), LOAD_WAIT)

    expect(screen.getByLabelText(/Job title/)).toHaveValue('Data Analyst')
    expect(screen.getByLabelText(/^Company/)).toHaveValue('Initech')
    expect(screen.getByLabelText(/Original posting/)).toHaveValue('https://example.com/other')
  })

  it('a refused "Try again" (409) on another failure brings the key card, and keeps what was typed', async () => {
    const user = startClock()
    const { fake } = openFailed('PAGE_TIMEOUT', fakeAiKeyServer(makeAiKey()).handlers)
    await user.type(await screen.findByLabelText(/Job title/, undefined, LOAD_WAIT), 'Data Analyst')
    server.use(http.post('*/api/extractions', () => errorEnvelope(409, 'AI_KEY_REQUIRED', failureMessages.AI_KEY_REQUIRED ?? ''), { once: true }))
    await user.click(screen.getByRole('button', { name: 'Try again' }))

    expect(await screen.findByRole('heading', { name: 'Add your Gemini key to read job links' }, LOAD_WAIT)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
    expect(screen.getByLabelText(/Job title/)).toHaveValue('Data Analyst')
    expect(screen.getByText(failureMessages.PAGE_TIMEOUT ?? '')).toBeInTheDocument()
    expect(fake.submitted).toEqual([])
  })
})
