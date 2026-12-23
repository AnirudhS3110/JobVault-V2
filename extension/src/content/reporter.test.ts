import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyStats, type CollectedPost } from '../types'
import type { ContentMessage } from '../messages'
import { createReporter } from './reporter'

const post = (key: string, text = 'We are hiring'): CollectedPost => ({
  key,
  kind: 'POST',
  url: null,
  linkSource: 'none',
  text,
  cutOff: false,
  author: null,
  title: null,
  company: null,
  location: null,
  audience: 'UNKNOWN',
  collectedAt: 1,
})

const keysOf = (send: ReturnType<typeof vi.fn>, call: number) =>
  (send.mock.calls[call]?.[0] as ContentMessage).posts.map((entry) => entry.key)

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('createReporter', () => {
  it('sends a report once when it arrives', async () => {
    const send = vi.fn(() => Promise.resolve({ ok: true }))
    const reporter = createReporter({ send, onStop: vi.fn() })
    reporter.report([post('a')], emptyStats(), 1)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(send).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['the background cannot be reached', () => Promise.reject(new Error('no receiver'))],
    ['the background could not save it', () => Promise.resolve({ ok: false })],
  ])('sends the posts again when %s', async (_name, failure) => {
    const send = vi.fn<(message: ContentMessage) => Promise<unknown>>(() => Promise.resolve({ ok: true }))
    send.mockImplementationOnce(failure)
    const reporter = createReporter({ send, onStop: vi.fn() })
    reporter.report([post('a')], emptyStats(), 1)
    await vi.advanceTimersByTimeAsync(5_000)
    expect(send).toHaveBeenCalledTimes(2)
    expect(keysOf(send, 1)).toEqual(['a'])
    // The browser lists every warning as an error, and nothing was lost.
    expect(console.warn).not.toHaveBeenCalled()
  })

  it('adds posts that did not arrive to the next report, and keeps the newer text of the same post', async () => {
    const send = vi.fn<(message: ContentMessage) => Promise<unknown>>(() => Promise.resolve({ ok: true }))
    send.mockRejectedValueOnce(new Error('no receiver'))
    const reporter = createReporter({ send, onStop: vi.fn() })
    reporter.report([post('a'), post('b')], emptyStats(), 2)
    await vi.advanceTimersByTimeAsync(0)
    reporter.report([post('b', 'We are hiring, the whole text'), post('c')], emptyStats(), 3)
    expect(keysOf(send, 1)).toEqual(['a', 'b', 'c'])
    expect((send.mock.calls[1]?.[0] as ContentMessage).posts[1]?.text).toBe('We are hiring, the whole text')
  })

  it('stops when told to, and does not try for ever', async () => {
    const onStop = vi.fn()
    const told = createReporter({ send: () => Promise.resolve({ ok: false, stop: true }), onStop })
    told.report([post('a')], emptyStats(), 1)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(onStop).toHaveBeenCalledTimes(1)

    const send = vi.fn(() => Promise.reject(new Error('no receiver')))
    const failing = createReporter({ send, onStop: vi.fn() })
    failing.report([post('a')], emptyStats(), 1)
    await vi.advanceTimersByTimeAsync(600_000)
    expect(send.mock.calls.length).toBeLessThanOrEqual(6)
    failing.report([post('b')], emptyStats(), 2)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(console.warn).toHaveBeenCalledTimes(1)
  })

  it('sends nothing after it is stopped', async () => {
    const send = vi.fn(() => Promise.reject(new Error('no receiver')))
    const reporter = createReporter({ send, onStop: vi.fn() })
    reporter.report([post('a')], emptyStats(), 1)
    await vi.advanceTimersByTimeAsync(0)
    reporter.stop()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(send).toHaveBeenCalledTimes(1)
  })
})
