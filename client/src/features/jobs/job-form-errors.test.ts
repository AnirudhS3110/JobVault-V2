import { describe, expect, it } from 'vitest'
import { mapServerErrors } from '@/features/jobs/job-form-errors'
import { ApiError } from '@/services/api-error'

const validation = (details: unknown) =>
  new ApiError({ status: 400, code: 'VALIDATION_ERROR', message: 'Request validation failed', details })

describe('mapServerErrors', () => {
  it('maps each detail to the field its path names', () => {
    const result = mapServerErrors(
      validation([
        { path: 'title', message: 'Too long' },
        { path: 'sourceUrl', message: 'Must be a valid http(s) URL' },
      ]),
    )
    expect(result).toEqual({
      fields: [
        { field: 'title', message: 'Too long' },
        { field: 'sourceUrl', message: 'Must be a valid http(s) URL' },
      ],
      other: [],
    })
  })

  it('maps a dotted path such as skills.3 to the skills field', () => {
    expect(mapServerErrors(validation([{ path: 'skills.3', message: 'Too long' }]))?.fields).toEqual([
      { field: 'skills', message: 'Too long' },
    ])
  })

  it('maps the HR contact fields, including their indexed items', () => {
    expect(
      mapServerErrors(
        validation([
          { path: 'contactEmails', message: 'Too many emails' },
          { path: 'contactPhones.2', message: 'Bad phone' },
        ]),
      )?.fields,
    ).toEqual([
      { field: 'contactEmails', message: 'Too many emails' },
      { field: 'contactPhones', message: 'Bad phone' },
    ])
  })

  it('maps the department field', () => {
    expect(mapServerErrors(validation([{ path: 'department', message: 'Invalid option' }]))?.fields).toEqual([
      { field: 'department', message: 'Invalid option' },
    ])
  })

  it('keeps messages that name no field of the form', () => {
    const result = mapServerErrors(validation([{ path: '', message: 'At least one field is required' }, { path: 'createdBy', message: 'Unrecognized key' }]))
    expect(result).toEqual({ fields: [], other: ['At least one field is required', 'Unrecognized key'] })
  })

  it('falls back to the error message when there are no details', () => {
    expect(mapServerErrors(validation(undefined))).toEqual({ fields: [], other: ['Request validation failed'] })
  })

  it('ignores details of the wrong shape', () => {
    expect(mapServerErrors(validation([null, 'x', { path: 'title' }, { path: 'title', message: 'Bad' }]))?.fields).toEqual([
      { field: 'title', message: 'Bad' },
    ])
  })

  it('is null for any other error', () => {
    expect(mapServerErrors(new ApiError({ status: 500, code: 'INTERNAL_SERVER_ERROR', message: 'x' }))).toBeNull()
    expect(mapServerErrors(new Error('x'))).toBeNull()
  })
})
