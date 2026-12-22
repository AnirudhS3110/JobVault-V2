import { describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import { fetchExploreJobs, fetchJob, fetchJobFilters, isJobId, jobKeys } from '@/features/jobs/jobs-api'
import type { Job } from '@/features/jobs/job-schemas'
import { server } from '@/test/msw-server'
import {
  exploreRaw,
  fakeJobsServer,
  filterOption,
  jobDetail,
  JOB_ID,
  makeJob,
  makeJobFilters,
  makeJobs,
} from '@/test/jobs-handlers'

describe('isJobId', () => {
  it('accepts 24 hex characters only', () => {
    expect(isJobId(JOB_ID)).toBe(true)
    expect(isJobId('abc')).toBe(false)
    expect(isJobId(`${JOB_ID}0`)).toBe(false)
    expect(isJobId('zzzzzzzzzzzzzzzzzzzzzzzz')).toBe(false)
  })
})

describe('jobKeys', () => {
  it('puts every jobs query under one prefix so one invalidation reaches them all', () => {
    expect(jobKeys.explore({ q: 'a', page: 1 }).slice(0, 1)).toEqual(jobKeys.all)
    expect(jobKeys.filters({ q: 'a', page: 1 }).slice(0, 1)).toEqual(jobKeys.all)
    expect(jobKeys.detail(JOB_ID).slice(0, 1)).toEqual(jobKeys.all)
  })
})

describe('fetchExploreJobs', () => {
  it('asks for the page with the server default limit and leaves out an empty search', async () => {
    const fake = fakeJobsServer(makeJobs(3))
    server.use(...fake.handlers)

    const result = await fetchExploreJobs({ q: '', page: 2 })

    expect(result.pagination).toMatchObject({ page: 2, limit: 20 })
    const url = fake.listRequests[0]
    expect(url?.searchParams.get('page')).toBe('2')
    expect(url?.searchParams.get('limit')).toBe('20')
    expect(url?.searchParams.has('q')).toBe(false)
  })

  it('sends the search text', async () => {
    const fake = fakeJobsServer(makeJobs(3))
    server.use(...fake.handlers)

    await fetchExploreJobs({ q: 'job 2', page: 1 })

    expect(fake.listRequests[0]?.searchParams.get('q')).toBe('job 2')
  })

  it('sends list filters as repeated keys without brackets', async () => {
    const fake = fakeJobsServer(makeJobs(3))
    server.use(...fake.handlers)

    await fetchExploreJobs({
      q: '',
      page: 1,
      department: ['DESIGN', 'SALES'],
      workMode: ['REMOTE'],
      experience: 3,
      location: ['Pune', 'Mumbai'],
      jobType: ['FULL_TIME'],
      salary: ['6-10'],
      stipend: ['0-10'],
      duration: [6, 3],
      skill: ['C++', 'C#', 'R&D', 'a,b'],
      postedWithin: '7',
      openOnly: true,
      sort: 'closing',
    })

    const url = fake.listRequests[0]
    expect(url?.search).not.toContain('[')
    expect(url?.search).not.toContain('%5B')
    expect(url?.searchParams.getAll('department')).toEqual(['DESIGN', 'SALES'])
    expect(url?.searchParams.getAll('skill')).toEqual(['C++', 'C#', 'R&D', 'a,b'])
    expect(url?.searchParams.getAll('duration')).toEqual(['6', '3'])
    expect(url?.searchParams.get('experience')).toBe('3')
    expect(url?.searchParams.get('postedWithin')).toBe('7')
    expect(url?.searchParams.get('openOnly')).toBe('true')
    expect(url?.searchParams.get('sort')).toBe('closing')
    expect(url?.searchParams.get('page')).toBe('1')
  })

  it('rejects an answer of the wrong shape with INVALID_RESPONSE', async () => {
    server.use(exploreRaw({ jobs: [{ id: 1 }] }))

    await expect(fetchExploreJobs({ q: '', page: 1 })).rejects.toMatchObject({ code: 'INVALID_RESPONSE' })
  })

  it('accepts a job without a creator, a picture or optional fields', async () => {
    const job = makeJob({ createdBy: null, location: null, closingDate: null, skills: [] })
    server.use(exploreRaw({ jobs: [job], pagination: { page: 1, limit: 20, total: 1, totalPages: 1 } }))

    const result = await fetchExploreJobs({ q: '', page: 1 })

    expect(result.jobs[0]?.createdBy).toBeNull()
  })

  it('counts a missing department in an older answer as null', async () => {
    const job: Partial<Job> = { ...makeJob() }
    delete job.department
    server.use(exploreRaw({ jobs: [job], pagination: { page: 1, limit: 20, total: 1, totalPages: 1 } }))

    const result = await fetchExploreJobs({ q: '', page: 1 })

    expect(result.jobs[0]?.department).toBeNull()
  })

  it('treats missing contact lists on an older job as empty', async () => {
    const job: Partial<Job> = { ...makeJob() }
    delete job.contactEmails
    delete job.contactPhones
    server.use(exploreRaw({ jobs: [job], pagination: { page: 1, limit: 20, total: 1, totalPages: 1 } }))

    const result = await fetchExploreJobs({ q: '', page: 1 })

    expect(result.jobs[0]?.contactEmails).toEqual([])
    expect(result.jobs[0]?.contactPhones).toEqual([])
  })
})

describe('fetchJobFilters', () => {
  it('asks for the counts with the search and filters, but without page, limit or sort', async () => {
    const filters = makeJobFilters({
      department: [filterOption('DESIGN', 4)],
      experience: { count: 7 },
    })
    const fake = fakeJobsServer(makeJobs(3), { filters })
    server.use(...fake.handlers)

    const result = await fetchJobFilters({
      q: 'design',
      page: 2,
      department: ['DESIGN'],
      skill: ['C++'],
      experience: 2,
      openOnly: true,
      sort: 'closing',
    })

    expect(result).toEqual(filters)
    const url = fake.filterRequests[0]
    expect(url?.pathname).toMatch(/\/api\/jobs\/filters$/)
    expect(url?.searchParams.get('q')).toBe('design')
    expect(url?.searchParams.getAll('department')).toEqual(['DESIGN'])
    expect(url?.searchParams.getAll('skill')).toEqual(['C++'])
    expect(url?.searchParams.get('experience')).toBe('2')
    expect(url?.searchParams.get('openOnly')).toBe('true')
    expect(url?.searchParams.has('page')).toBe(false)
    expect(url?.searchParams.has('limit')).toBe(false)
    expect(url?.searchParams.has('sort')).toBe(false)
  })

  it('rejects an answer of the wrong shape with INVALID_RESPONSE', async () => {
    server.use(
      http.get('*/api/jobs/filters', () =>
        HttpResponse.json({ success: true, data: { filters: { department: 'not a list' } } }),
      ),
    )

    await expect(fetchJobFilters({ q: '', page: 1 })).rejects.toMatchObject({ code: 'INVALID_RESPONSE' })
  })
})

describe('fetchJob', () => {
  it('returns the job with its description', async () => {
    server.use(jobDetail(makeJob({ description: 'Build APIs' })))

    await expect(fetchJob(JOB_ID)).resolves.toMatchObject({ id: JOB_ID, description: 'Build APIs' })
  })
})
