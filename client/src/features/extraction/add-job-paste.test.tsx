import { screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PASTE_NO_LINK, PASTE_REFUSED } from '@/features/extraction/extraction-copy'
import { LOAD_WAIT, openAddJob, startClock, waitUntil } from '@/test/add-job-helpers'
import { fakeAiKeyServer } from '@/test/ai-key-handlers'
import { server } from '@/test/msw-server'

vi.setConfig({ testTimeout: 20_000 })

const LINKEDIN = 'https://www.linkedin.com/jobs/view/123?x=1&y=2'
const KEY = 'fake-gemini-key-000000009z8y'
const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard')

function setClipboard(value: unknown) {
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value })
}

afterEach(() => {
  if (originalClipboard) Object.defineProperty(navigator, 'clipboard', originalClipboard)
  else Reflect.deleteProperty(navigator, 'clipboard')
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('Add job: Paste link from the clipboard', () => {
  it('finds the link in copied text, fills the box, clears an earlier error and reaches the draft', async () => {
    const user = startClock()
    setClipboard({ readText: vi.fn(() => Promise.resolve(`Check out this job at Acme: ${LINKEDIN}.`)) })
    const { fake, queryClient } = openAddJob()

    const field = await screen.findByLabelText('Link to the job posting', undefined, LOAD_WAIT)
    expect(screen.getByRole('button', { name: 'Paste link' })).toBeInTheDocument()

    await user.type(field, 'ftp://example.com/job')
    await user.click(screen.getByRole('button', { name: 'Read the posting' }))
    expect(await screen.findByText(/Enter a web address that starts with http/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Paste link' }))
    await waitUntil(() => expect(field).toHaveValue(LINKEDIN))
    expect(screen.queryByText(/Enter a web address that starts with http/)).not.toBeInTheDocument()
    expect(fake.submitted).toEqual([])

    // The page's draft is what the box shows again after the key card replaces the form.
    server.use(...fakeAiKeyServer(null).handlers)
    await queryClient.invalidateQueries()
    await screen.findByRole('heading', { name: 'Add your Gemini key to read job links' }, LOAD_WAIT)
    await user.type(screen.getByLabelText('Gemini API key'), KEY)
    await user.click(screen.getByRole('button', { name: 'Save key' }))
    expect(await screen.findByLabelText('Link to the job posting', undefined, LOAD_WAIT)).toHaveValue(LINKEDIN)
  })

  it('says plainly when the clipboard has no link', async () => {
    const user = startClock()
    setClipboard({ readText: vi.fn(() => Promise.resolve('just some text without a link')) })
    const { fake } = openAddJob()
    const field = await screen.findByLabelText('Link to the job posting', undefined, LOAD_WAIT)

    await user.click(screen.getByRole('button', { name: 'Paste link' }))
    expect(await screen.findByText(PASTE_NO_LINK)).toBeInTheDocument()
    expect(field).toHaveValue('')
    expect(fake.submitted).toEqual([])
  })

  it('says plainly when reading the clipboard is refused', async () => {
    const user = startClock()
    setClipboard({ readText: vi.fn(() => Promise.reject(new Error('denied'))) })
    const { fake } = openAddJob()
    const field = await screen.findByLabelText('Link to the job posting', undefined, LOAD_WAIT)

    await user.click(screen.getByRole('button', { name: 'Paste link' }))
    expect(await screen.findByText(PASTE_REFUSED)).toBeInTheDocument()
    expect(field).toHaveValue('')
    expect(fake.submitted).toEqual([])
  })

  it('offers no Paste link button when the browser cannot read the clipboard', async () => {
    startClock()
    setClipboard({})
    openAddJob()
    await screen.findByLabelText('Link to the job posting', undefined, LOAD_WAIT)
    expect(screen.queryByRole('button', { name: 'Paste link' })).not.toBeInTheDocument()
  })
})
