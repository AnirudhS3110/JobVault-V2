import { http, HttpResponse } from 'msw'
import type { Job, JobApplication, JobFilters } from '@/features/jobs/job-schemas'
import { unauthorizedEnvelope } from '@/test/auth-handlers'

// Bodies follow docs/API.md ("Jobs" and "Applications"). Ids are 24 hex characters, as the server issues them.

export const JOB_ID = '665f1c2e9b1e8a0012345678'

export function makeJob(overrides: Partial<Job> = {}): Job {
  return {
    id: JOB_ID,
    title: 'Backend Engineer',
    company: 'Acme',
    department: null,
    description: 'Build APIs',
    sourceUrl: 'https://example.com/jobs/1',
    site: 'OTHER',
    applicationUrl: 'https://example.com/apply',
    location: 'Remote',
    employmentType: 'Full-time',
    experience: '2+ years',
    salary: '$100k',
    internshipDuration: null,
    skills: ['Node.js', 'MongoDB'],
    closingDate: '2099-01-31T00:00:00.000Z',
    visibility: 'PUBLIC',
    communities: [],
    contactEmails: [],
    contactPhones: [],
    createdBy: { name: 'Jane Doe', profilePicture: null },
    isOwner: false,
    application: null,
    createdAt: '2026-12-15T12:00:00.000Z',
    updatedAt: '2026-12-15T12:00:00.000Z',
    ...overrides,
  }
}

/** `count` distinct jobs, newest first like the server's list: "Job 1", "Job 2", ... */
export function makeJobs(count: number): Job[] {
  return Array.from({ length: count }, (_, index) =>
    makeJob({
      id: (index + 1).toString(16).padStart(24, '0'),
      title: `Job ${index + 1}`,
      company: `Company ${index + 1}`,
      description: null,
    }),
  )
}

export function notFoundEnvelope(message = 'Job not found') {
  return HttpResponse.json({ success: false, error: { code: 'NOT_FOUND', message } }, { status: 404 })
}

export function serverErrorEnvelope() {
  return HttpResponse.json(
    { success: false, error: { code: 'INTERNAL_SERVER_ERROR', message: 'Something went wrong' } },
    { status: 500 },
  )
}

/** The caller's tracker as the fake server keeps it: job id -> the `{ id, status }` summary a job carries. */
export type FakeApplications = Map<string, JobApplication>

/** What a record holds besides its id and status (docs/API.md "Applications"). */
export interface FakeRecord {
  notes: string | null
  appliedAt: string | null
  savedAt: string
  statusUpdatedAt: string
}

export interface FakeAvailability {
  state: 'HIDDEN_BY_POSTER' | 'REMOVED'
  reason: string | null
}

/** The first move to Applied stamps this, like the server's "now". */
export const APPLIED_STAMP = '2026-12-16T09:30:00.000Z'

function validationError(path: string, message: string) {
  return HttpResponse.json(
    { success: false, error: { code: 'VALIDATION_ERROR', message: 'Request validation failed', details: [{ path, message }] } },
    { status: 400 },
  )
}

/** An empty filter answer (`GET /api/jobs/filters`), with any sections a test wants filled in. */
export function makeJobFilters(overrides: Partial<JobFilters> = {}): JobFilters {
  return {
    department: [],
    workMode: [],
    site: [],
    location: [],
    experience: { count: 0 },
    jobType: [],
    salary: [],
    stipend: [],
    duration: [],
    skill: [],
    postedWithin: [],
    openOnly: { count: 0 },
    ...overrides,
  }
}

/** An option of `GET /api/jobs/filters`. */
export function filterOption(value: string, count: number): { value: string; count: number } {
  return { value, count }
}

export function filtersFail() {
  return http.get('*/api/jobs/filters', () => serverErrorEnvelope())
}

function matchingJobs(jobs: readonly Job[], url: URL): Job[] {
  const words = (url.searchParams.get('q') ?? '').toLowerCase().split(/\s+/).filter(Boolean)
  const departments = url.searchParams.getAll('department')
  const sites = url.searchParams.getAll('site')
  const locations = url.searchParams.getAll('location').map((value) => value.toLowerCase())
  const skills = url.searchParams.getAll('skill').map((value) => value.toLowerCase())
  const openOnly = url.searchParams.get('openOnly') === 'true'
  const now = Date.now()
  const matching = jobs.filter((job) => {
    const text = `${job.title} ${job.company}`.toLowerCase()
    if (!words.every((word) => text.includes(word))) return false
    if (departments.length > 0 && (!job.department || !departments.includes(job.department))) return false
    if (sites.length > 0 && !sites.includes(job.site)) return false
    if (locations.length > 0 && (!job.location || !locations.includes(job.location.toLowerCase()))) return false
    if (skills.length > 0 && !skills.some((skill) => job.skills.some((candidate) => candidate.toLowerCase() === skill))) return false
    if (openOnly && job.closingDate && new Date(job.closingDate).getTime() < now) return false
    return true
  })
  if (url.searchParams.get('sort') !== 'closing') return matching
  return [...matching].sort((a, b) => {
    const aTime = a.closingDate ? new Date(a.closingDate).getTime() : Number.POSITIVE_INFINITY
    const bTime = b.closingDate ? new Date(b.closingDate).getTime() : Number.POSITIVE_INFINITY
    return aTime === bTime ? 0 : aTime - bTime
  })
}

interface FakeJobsOptions {
  /** Counts and options the fake `/api/jobs/filters` answers with. */
  filters?: Partial<JobFilters>
}

/**
 * A small in-memory version of the jobs and applications endpoints, so a save or a move really changes what the
 * next `GET` returns (the app refetches after every change; a static answer would undo the change on screen).
 * `GET /api/jobs` filters by `q`, department, place, skills, openOnly and sort, and pages by `page` and `limit`.
 * `GET /api/jobs/filters` answers the given counts (empty by default).
 * `GET /api/applications` filters by `status`, sorts by the last status change (newest first) and pages like the server;
 * `PATCH` applies status, notes and applied date with the server's rules (notes at most 5000 characters, the first
 * move to Applied stamps the date). Mark a job `unavailable` to see what the tracker shows once its poster hid or
 * removed it. Override one endpoint in a test with `server.use(...)` placed before these handlers.
 */
export function fakeJobsServer(all: readonly Job[], options: FakeJobsOptions = {}) {
  const applications: FakeApplications = new Map(all.flatMap((job) => (job.application ? [[job.id, job.application] as const] : [])))
  const records = new Map<string, FakeRecord>()
  const unavailable = new Map<string, FakeAvailability>()
  const listRequests: URL[] = []
  const filterRequests: URL[] = []
  const applicationRequests: URL[] = []
  const saves: string[] = []
  const deletes: string[] = []
  const patches: { id: string; body: Record<string, unknown> }[] = []
  const filters = makeJobFilters({ openOnly: { count: all.length }, ...options.filters })
  /** Awaited before a PATCH is answered: a test holds the answer back to look at the screen in between. */
  const hooks: { beforePatch?: (id: string) => Promise<void> | void } = {}
  /** Application ids whose PATCH is refused with a 500. */
  const refusePatch = new Set<string>()
  let clock = 0
  const tick = () => new Date(Date.UTC(2026, 11, 15, 10, 0, 0) + ++clock * 1000).toISOString()

  const view = (job: Job): Job => ({ ...job, application: applications.get(job.id) ?? null })
  const recordOf = (application: JobApplication): FakeRecord => {
    let record = records.get(application.id)
    if (!record) {
      const stamp = tick()
      record = { notes: null, appliedAt: null, savedAt: stamp, statusUpdatedAt: stamp }
      records.set(application.id, record)
    }
    return record
  }
  const entryOf = (id: string) => [...applications.entries()].find(([, application]) => application.id === id)

  /** One application as the API returns it; the job has no description in lists. */
  const applicationView = (jobId: string, application: JobApplication, withDescription: boolean) => {
    const job = all.find((candidate) => candidate.id === jobId)
    const gone = unavailable.get(jobId)
    const record = recordOf(application)
    return {
      id: application.id,
      jobId,
      status: application.status,
      ...record,
      createdAt: record.savedAt,
      updatedAt: record.statusUpdatedAt,
      availability: gone ?? { state: 'AVAILABLE', reason: null },
      job: gone || !job ? null : { ...view(job), description: withDescription ? job.description : null },
    }
  }

  const handlers = [
    http.get('*/api/jobs', ({ request }) => {
      const url = new URL(request.url)
      listRequests.push(url)
      const page = Number(url.searchParams.get('page') ?? 1)
      const limit = Number(url.searchParams.get('limit') ?? 20)
      const matching = matchingJobs(all, url)
      const jobs = matching.slice((page - 1) * limit, page * limit).map(view)
      const totalPages = Math.ceil(matching.length / limit)
      return HttpResponse.json({ success: true, data: { jobs, pagination: { page, limit, total: matching.length, totalPages } } })
    }),
    http.get('*/api/jobs/filters', ({ request }) => {
      filterRequests.push(new URL(request.url))
      return HttpResponse.json({ success: true, data: { filters } })
    }),
    http.get('*/api/jobs/:id', ({ params }) => {
      const job = all.find((candidate) => candidate.id === params.id)
      return job ? HttpResponse.json({ success: true, data: { job: view(job) } }) : notFoundEnvelope()
    }),
    http.post('*/api/applications', async ({ request }) => {
      const { jobId } = (await request.json()) as { jobId: string }
      saves.push(jobId)
      if (!all.some((job) => job.id === jobId)) return notFoundEnvelope()
      const existing = applications.get(jobId)
      const application: JobApplication = existing ?? { id: `a${jobId.slice(1)}`, status: 'SAVED' }
      applications.set(jobId, application)
      return HttpResponse.json({ success: true, data: { application } }, { status: existing ? 200 : 201 })
    }),
    http.get('*/api/applications', ({ request }) => {
      const url = new URL(request.url)
      applicationRequests.push(url)
      const status = url.searchParams.get('status')
      const page = Number(url.searchParams.get('page') ?? 1)
      const limit = Number(url.searchParams.get('limit') ?? 50)
      const matching = [...applications.entries()]
        .filter(([, application]) => !status || application.status === status)
        .map(([jobId, application]) => applicationView(jobId, application, false))
        .sort((a, b) => b.statusUpdatedAt.localeCompare(a.statusUpdatedAt) || b.id.localeCompare(a.id))
      const items = matching.slice((page - 1) * limit, page * limit)
      const totalPages = Math.ceil(matching.length / limit)
      return HttpResponse.json({
        success: true,
        data: { applications: items, pagination: { page, limit, total: matching.length, totalPages } },
      })
    }),
    http.get('*/api/applications/:id', ({ params }) => {
      const entry = entryOf(String(params.id))
      if (!entry) return notFoundEnvelope('Application not found')
      return HttpResponse.json({ success: true, data: { application: applicationView(entry[0], entry[1], true) } })
    }),
    http.patch('*/api/applications/:id', async ({ params, request }) => {
      const body = (await request.json()) as Record<string, unknown>
      patches.push({ id: String(params.id), body })
      await hooks.beforePatch?.(String(params.id))
      if (refusePatch.has(String(params.id))) return serverErrorEnvelope()
      const entry = entryOf(String(params.id))
      if (!entry) return notFoundEnvelope('Application not found')
      const [jobId, application] = entry
      const record = recordOf(application)
      if (typeof body.notes === 'string' && body.notes.trim().length > 5000) {
        return validationError('notes', 'Notes must be at most 5000 characters')
      }
      const next: JobApplication = { ...application }
      if (typeof body.status === 'string' && body.status !== application.status) {
        next.status = body.status as JobApplication['status']
        record.statusUpdatedAt = tick()
        if (next.status === 'APPLIED' && !record.appliedAt && !('appliedAt' in body)) record.appliedAt = APPLIED_STAMP
      }
      if ('notes' in body) record.notes = typeof body.notes === 'string' && body.notes.trim() ? body.notes.trim() : null
      if ('appliedAt' in body) record.appliedAt = typeof body.appliedAt === 'string' ? `${body.appliedAt}T00:00:00.000Z` : null
      applications.set(jobId, next)
      return HttpResponse.json({ success: true, data: { application: applicationView(jobId, next, true) } })
    }),
    http.delete('*/api/applications/:id', ({ params }) => {
      deletes.push(String(params.id))
      const entry = entryOf(String(params.id))
      if (!entry) return notFoundEnvelope('Application not found')
      applications.delete(entry[0])
      records.delete(entry[1].id)
      return HttpResponse.json({ success: true, data: { deleted: true } })
    }),
  ]

  return { handlers, applications, records, unavailable, listRequests, filterRequests, applicationRequests, saves, deletes, patches, hooks, refusePatch }
}

export function exploreRaw(data: unknown) {
  return http.get('*/api/jobs', () => HttpResponse.json({ success: true, data }))
}

export function exploreFails() {
  return http.get('*/api/jobs', () => serverErrorEnvelope())
}

export function exploreUnauthorized() {
  return http.get('*/api/jobs', () => unauthorizedEnvelope())
}

export function jobDetail(job: Job) {
  return http.get(`*/api/jobs/${job.id}`, () => HttpResponse.json({ success: true, data: { job } }))
}

export function jobDetailNotFound(id: string = JOB_ID) {
  return http.get(`*/api/jobs/${id}`, () => notFoundEnvelope())
}

export function saveFails(status: number, code: string) {
  return http.post('*/api/applications', () =>
    HttpResponse.json({ success: false, error: { code, message: 'Refused' } }, { status }),
  )
}

export function unsaveFails(status: number, code: string) {
  return http.delete('*/api/applications/:id', () =>
    HttpResponse.json({ success: false, error: { code, message: 'Refused' } }, { status }),
  )
}
