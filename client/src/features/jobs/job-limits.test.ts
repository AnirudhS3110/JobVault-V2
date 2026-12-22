import { describe, expect, it } from 'vitest'
import { JOB_LIMITS } from '@/features/jobs/job-limits'

// The numbers of docs/API.md "Jobs", "Input rules", written out once more on purpose: the form tests are built from
// JOB_LIMITS, so only this file notices when a limit drifts away from the documented one.
describe('JOB_LIMITS', () => {
  it('are the limits the server documents', () => {
    expect(JOB_LIMITS).toEqual({
      title: 200,
      company: 200,
      url: 2048,
      description: 20000,
      location: 200,
      experience: 200,
      salary: 200,
      employmentType: 100,
      internshipDuration: 100,
      skills: 30,
      communities: 10,
      skill: 50,
      contactEmails: 5,
      contactPhones: 5,
      contactEmail: 254,
      contactPhone: 30,
    })
  })
})
