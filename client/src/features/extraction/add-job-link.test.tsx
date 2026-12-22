import { act, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { URL_SUBMIT } from '@/features/extraction/extraction-copy'
import { LOAD_WAIT, openAddJob, startClock } from '@/test/add-job-helpers'
import { fakeAiKeyServer } from '@/test/ai-key-handlers'
import { PAGE_URL } from '@/test/extraction-handlers'

vi.setConfig({ testTimeout: 20_000 })

const KEY = 'fake-gemini-key-000000009z8y'

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('Add job: a link in the address', () => {
  it('fills the link box, starts no extraction, and keeps the link after a reload', async () => {
    const path = `/jobs/new?link=${encodeURIComponent(PAGE_URL)}`
    const first = openAddJob(path)
    expect(await screen.findByLabelText('Link to the job posting', undefined, LOAD_WAIT)).toHaveValue(PAGE_URL)
    expect(first.fake.submitted).toEqual([])
    first.unmount()

    const second = openAddJob(path)
    expect(await screen.findByLabelText('Link to the job posting', undefined, LOAD_WAIT)).toHaveValue(PAGE_URL)
    expect(second.fake.submitted).toEqual([])
  })

  it('keeps the link while a Gemini key is added first', async () => {
    const user = startClock()
    const { fake } = openAddJob(`/jobs/new?link=${encodeURIComponent(PAGE_URL)}`, {}, undefined, fakeAiKeyServer(null).handlers)

    expect(await screen.findByRole('heading', { name: 'Add your Gemini key to read job links' }, LOAD_WAIT)).toBeInTheDocument()
    expect(screen.queryByLabelText('Link to the job posting')).not.toBeInTheDocument()
    expect(fake.submitted).toEqual([])

    await user.type(screen.getByLabelText('Gemini API key'), KEY)
    await user.click(screen.getByRole('button', { name: 'Save key' }))

    expect(await screen.findByLabelText('Link to the job posting', undefined, LOAD_WAIT)).toHaveValue(PAGE_URL)
    expect(fake.submitted).toEqual([])
  })

  it('ignores an unusable link', async () => {
    startClock()
    const bad = openAddJob(`/jobs/new?link=${encodeURIComponent('javascript:alert(1)')}`)
    expect(await screen.findByLabelText('Link to the job posting', undefined, LOAD_WAIT)).toHaveValue('')
    expect(bad.fake.submitted).toEqual([])
    bad.unmount()

    openAddJob(`/jobs/new?link=${encodeURIComponent('https://user:pass@example.com/job')}`)
    expect(await screen.findByLabelText('Link to the job posting', undefined, LOAD_WAIT)).toHaveValue('')
  })

  it('still has the link the person typed after starting and going back', async () => {
    const user = startClock()
    const { fake, router } = openAddJob('/jobs/new')
    await user.type(await screen.findByLabelText('Link to the job posting', undefined, LOAD_WAIT), PAGE_URL)
    await user.click(screen.getByRole('button', { name: URL_SUBMIT }))
    await waitFor(() => expect(router.state.location.search).toContain('task='))
    expect(fake.submitted).toHaveLength(1)

    await act(() => router.navigate(-1))

    expect(await screen.findByLabelText('Link to the job posting', undefined, LOAD_WAIT)).toHaveValue(PAGE_URL)
  })
})
