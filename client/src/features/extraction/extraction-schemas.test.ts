import { describe, expect, it } from 'vitest'
import { extractionTaskSchema, isFinished, progressStageOf } from '@/features/extraction/extraction-schemas'
import { makeDraft, makeTask } from '@/test/extraction-handlers'

describe('extractionTaskSchema', () => {
  it('accepts the example of docs/API.md', () => {
    const task = makeTask({ status: 'COMPLETED', stage: 'COMPLETED', extractedData: makeDraft() })
    expect(extractionTaskSchema.safeParse(task).success).toBe(true)
  })

  it('accepts a failed task with its error and ignores fields it does not know', () => {
    const parsed = extractionTaskSchema.safeParse({
      ...makeTask({ status: 'FAILED', stage: 'FAILED', error: { code: 'PAGE_TIMEOUT', message: 'Slow.' } }),
      finalUrl: 'https://example.com/',
      somethingNew: 1,
    })
    expect(parsed.success).toBe(true)
  })

  it('accepts extracted HR contacts and an older task without them', () => {
    const withContacts = makeTask({
      status: 'COMPLETED',
      stage: 'COMPLETED',
      extractedData: makeDraft({ contactEmails: ['careers@acme.example'], contactPhones: ['+91 98765 43210'] }),
    })
    expect(extractionTaskSchema.parse(withContacts).extractedData).toMatchObject({
      contactEmails: ['careers@acme.example'],
      contactPhones: ['+91 98765 43210'],
    })

    const older = makeTask({ status: 'COMPLETED', stage: 'COMPLETED', extractedData: makeDraft() })
    delete older.extractedData?.contactEmails
    delete older.extractedData?.contactPhones
    const parsed = extractionTaskSchema.parse(older)
    expect(parsed.extractedData?.contactEmails).toBeUndefined()
    expect(parsed.extractedData?.contactPhones).toBeUndefined()
  })

  it('tolerates a stage or error code it has never seen', () => {
    const parsed = extractionTaskSchema.safeParse(makeTask({ stage: 'BRAND_NEW', status: 'PROCESSING' }))
    expect(parsed.success).toBe(true)
  })

  it('rejects a status that is not one of the four, and a body without an id', () => {
    expect(extractionTaskSchema.safeParse({ ...makeTask(), status: 'DONE' }).success).toBe(false)
    expect(extractionTaskSchema.safeParse({ status: 'QUEUED' }).success).toBe(false)
  })
})

describe('isFinished and progressStageOf', () => {
  it('finishes at COMPLETED and FAILED only', () => {
    expect(isFinished({ status: 'QUEUED' })).toBe(false)
    expect(isFinished({ status: 'PROCESSING' })).toBe(false)
    expect(isFinished({ status: 'COMPLETED' })).toBe(true)
    expect(isFinished({ status: 'FAILED' })).toBe(true)
  })

  it('knows the five steps and nothing else', () => {
    expect(progressStageOf('OPENING_PAGE')).toBe('OPENING_PAGE')
    expect(progressStageOf('COMPLETED')).toBeNull()
    expect(progressStageOf('BRAND_NEW')).toBeNull()
  })
})
