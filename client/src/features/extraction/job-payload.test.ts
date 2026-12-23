import { describe, expect, it } from 'vitest'
import { requireVisibility, toConfirmPayload, toCreatePayload, toJobPayload } from '@/features/extraction/job-payload'
import type { JobFormValues } from '@/features/jobs/job-form-schema'
import { emptyJobFormValues } from '@/features/jobs/job-form-values'

const POST_URL = 'https://www.linkedin.com/feed/update/urn:li:activity:1'

function values(overrides: Partial<JobFormValues> = {}): JobFormValues {
  return { ...emptyJobFormValues(), title: 'Backend Engineer', company: 'Acme', sourceUrl: 'https://example.com/jobs/1', visibility: 'PRIVATE', ...overrides }
}

describe('toJobPayload', () => {
  it('sends empty optional fields as null, not as empty text', () => {
    expect(toJobPayload(values())).toEqual({
      title: 'Backend Engineer',
      company: 'Acme',
      department: null,
      applicationUrl: null,
      location: null,
      employmentType: null,
      experience: null,
      salary: null,
      internshipDuration: null,
      closingDate: null,
      skills: [],
      description: null,
      visibility: 'PRIVATE',
      contactEmails: [],
      contactPhones: [],
    })
  })

  it('never carries the address of the posting (a confirmed draft may not send it)', () => {
    expect('sourceUrl' in toJobPayload(values())).toBe(false)
  })

  it('keeps what was filled in and drops repeated skills', () => {
    const payload = toJobPayload(
      values({
        location: 'Remote',
        closingDate: '2027-01-31',
        skills: ['Node.js', 'node.js', 'SQL'],
        visibility: 'PUBLIC',
        contactEmails: ['careers@acme.example'],
        contactPhones: ['+91 98765 43210'],
      }),
    )
    expect(payload).toMatchObject({
      location: 'Remote',
      closingDate: '2027-01-31',
      skills: ['Node.js', 'SQL'],
      visibility: 'PUBLIC',
      contactEmails: ['careers@acme.example'],
      contactPhones: ['+91 98765 43210'],
    })
  })

  it('sends a chosen department', () => {
    expect(toJobPayload(values({ department: 'CYBER_SECURITY' }))).toMatchObject({ department: 'CYBER_SECURITY' })
  })

  it('refuses to build a payload when nobody chose a visibility', () => {
    expect(() => toJobPayload(values({ visibility: '' }))).toThrow(/visibility/)
    expect(() => requireVisibility('')).toThrow()
  })
})

describe('toCreatePayload', () => {
  it('adds the address of the posting for a job typed in by hand', () => {
    expect(toCreatePayload(values())).toMatchObject({ sourceUrl: 'https://example.com/jobs/1', title: 'Backend Engineer', visibility: 'PRIVATE' })
  })
})

describe('toConfirmPayload', () => {
  it('sends sourceUrl only when the task had no link', () => {
    const filled = values({ sourceUrl: POST_URL })
    expect(toConfirmPayload(filled, false)).not.toHaveProperty('sourceUrl')
    expect(toConfirmPayload(filled, true)).toMatchObject({ sourceUrl: POST_URL, title: 'Backend Engineer', visibility: 'PRIVATE' })
  })
})
