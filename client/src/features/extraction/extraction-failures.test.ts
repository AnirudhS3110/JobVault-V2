import { describe, expect, it } from 'vitest'
import { describeStartError, describeTaskFailure } from '@/features/extraction/extraction-failures'
import { ApiError } from '@/services/api-error'
import { failureMessages } from '@/test/extraction-handlers'

const KNOWN_CODES = [
  'SITE_RESTRICTED',
  'ACCESS_RESTRICTED',
  'URL_BLOCKED',
  'UNSUPPORTED_CONTENT',
  'PAGE_TIMEOUT',
  'NAVIGATION_FAILED',
  'JOB_LIST',
  'NOTHING_EXTRACTED',
  'AI_KEY_REQUIRED',
  'AI_KEY_MISSING',
  'AI_KEY_REJECTED',
  'RATE_LIMITED',
  'AI_UNAVAILABLE',
  'TASK_TIMEOUT',
  'WORKER_ERROR',
  'QUEUE_UNAVAILABLE',
] as const

const retryOf = (code: string) => describeTaskFailure({ code, message: 'x' }).retry

describe('describeTaskFailure', () => {
  it.each(KNOWN_CODES)('shows the server sentence for %s', (code) => {
    expect(describeTaskFailure({ code, message: failureMessages[code] ?? '' }).message).toBe(failureMessages[code])
  })

  it.each(KNOWN_CODES)('has its own sentence for %s when the server sends none', (code) => {
    expect(describeTaskFailure({ code, message: '  ' }).message).toBe(failureMessages[code])
  })

  it('offers "try again" only where trying again can help', () => {
    const retryable = KNOWN_CODES.filter((code) => retryOf(code) === 'yes')
    expect(retryable).toEqual(['PAGE_TIMEOUT', 'NAVIGATION_FAILED', 'RATE_LIMITED', 'AI_UNAVAILABLE', 'TASK_TIMEOUT', 'WORKER_ERROR', 'QUEUE_UNAVAILABLE'])
  })

  it('offers "try again" for a key problem only once a working key is saved', () => {
    expect(KNOWN_CODES.filter((code) => retryOf(code) === 'with-key')).toEqual(['AI_KEY_REQUIRED', 'AI_KEY_MISSING', 'AI_KEY_REJECTED'])
  })

  it('never offers "try again" where the page itself is the problem', () => {
    for (const code of ['SITE_RESTRICTED', 'ACCESS_RESTRICTED', 'URL_BLOCKED', 'UNSUPPORTED_CONTENT', 'JOB_LIST', 'NOTHING_EXTRACTED']) {
      expect(retryOf(code)).toBe('no')
    }
  })

  it('still gives a sensible answer for a code it does not know, and for no error at all', () => {
    expect(describeTaskFailure({ code: 'SOMETHING_NEW', message: 'It broke.' })).toEqual({ message: 'It broke.', retry: 'yes' })
    const none = describeTaskFailure(null)
    expect(none.retry).toBe('yes')
    expect(none.message).toContain('enter the details yourself')
  })
})

const apiError = (status: number, code: string, message = 'server text') => new ApiError({ status, code, message })

describe('describeStartError', () => {
  it('puts a malformed or unsafe address on the field', () => {
    expect(describeStartError(apiError(400, 'VALIDATION_ERROR')).kind).toBe('field')
    expect(describeStartError(apiError(400, 'URL_NOT_ALLOWED')).kind).toBe('field')
  })

  it('turns a restricted site into manual entry with the server sentence', () => {
    expect(describeStartError(apiError(422, 'SITE_RESTRICTED', 'Not for this site.'))).toEqual({ kind: 'restricted', message: 'Not for this site.' })
  })

  it('asks for a key when the server says one is required (409)', () => {
    expect(describeStartError(apiError(409, 'AI_KEY_REQUIRED'))).toEqual({ kind: 'key-required' })
  })

  it('has its own text for the limit (429) and the server sentence for an unavailable reader (503)', () => {
    const limit = describeStartError(apiError(429, 'EXTRACTION_LIMIT_REACHED'))
    expect(limit.kind).toBe('limit')
    expect(limit).toHaveProperty('title', expect.any(String))
    expect(describeStartError(apiError(503, 'EXTRACTION_UNAVAILABLE', 'Not now.'))).toEqual({ kind: 'unavailable', message: 'Not now.' })
  })

  it('uses its own sentence for an unavailable reader when the server sends none', () => {
    expect(describeStartError(apiError(503, 'EXTRACTION_UNAVAILABLE', ''))).toEqual({ kind: 'unavailable', message: failureMessages.EXTRACTION_UNAVAILABLE })
  })

  it('describes anything else without showing internals', () => {
    expect(describeStartError(new Error('stack trace here'))).toMatchObject({ kind: 'other' })
    expect(JSON.stringify(describeStartError(new Error('stack trace here')))).not.toContain('stack trace')
  })
})
