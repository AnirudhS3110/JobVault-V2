import { describe, expect, it } from 'vitest'
import { jobFiltersSchema, jobSchema } from '@/features/jobs/job-schemas'
import { makeJob, makeJobFilters } from '@/test/jobs-handlers'

describe('jobSchema website', () => {
  it('keeps a known website code', () => {
    expect(jobSchema.parse({ ...makeJob(), site: 'LINKEDIN' }).site).toBe('LINKEDIN')
  })

  it('accepts a missing, null or unknown website as OTHER instead of failing', () => {
    const withoutSite: Record<string, unknown> = { ...makeJob() }
    delete withoutSite.site
    expect(jobSchema.parse(withoutSite).site).toBe('OTHER')
    expect(jobSchema.parse({ ...withoutSite, site: null }).site).toBe('OTHER')
    expect(jobSchema.parse({ ...withoutSite, site: 'MYSPACE' }).site).toBe('OTHER')
  })
})

describe('jobFiltersSchema website', () => {
  it('parses the site options and treats a missing site section as empty', () => {
    const filters = makeJobFilters({ site: [{ value: 'LINKEDIN', count: 3 }] })
    expect(jobFiltersSchema.parse(filters).site).toEqual([{ value: 'LINKEDIN', count: 3 }])

    const old: Record<string, unknown> = { ...makeJobFilters() }
    delete old.site
    expect(jobFiltersSchema.parse(old).site).toEqual([])
  })
})
