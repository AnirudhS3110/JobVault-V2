import { http, HttpResponse } from 'msw'
import type { Job } from '@/features/jobs/job-schemas'
import { JOB_DEPARTMENT_CODES } from '@/features/jobs/job-departments'
import { makeJob, notFoundEnvelope, serverErrorEnvelope } from '@/test/jobs-handlers'

// Bodies and rules follow docs/API.md "Jobs" and the server's validation (the limits are written out here again, on
// purpose: a second copy that the client's own limits are checked against).

const MAX = {
  title: 200,
  company: 200,
  description: 20000,
  location: 200,
  experience: 200,
  salary: 200,
  employmentType: 100,
  internshipDuration: 100,
} as const
const TEXT_FIELDS = ['description', 'location', 'experience', 'salary', 'employmentType', 'internshipDuration'] as const
const ALLOWED = new Set([
  'title',
  'company',
  'department',
  'sourceUrl',
  'applicationUrl',
  'skills',
  'closingDate',
  'visibility',
  'communityIds',
  'contactEmails',
  'contactPhones',
  ...TEXT_FIELDS,
])

function validation(...details: { path: string; message: string }[]) {
  return HttpResponse.json(
    { success: false, error: { code: 'VALIDATION_ERROR', message: 'Request validation failed', details } },
    { status: 400 },
  )
}

function forbidden() {
  return HttpResponse.json(
    { success: false, error: { code: 'FORBIDDEN', message: 'You can only change your own jobs' } },
    { status: 403 },
  )
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return (url.protocol === 'http:' || url.protocol === 'https:') && !url.username && !url.password
  } catch {
    return false
  }
}

export type FakeDeletionReason = 'REMOVED_BY_CREATOR' | 'FAKE_OR_MISLEADING'

/**
 * A small in-memory version of the jobs endpoints a creator uses: `GET /api/jobs/mine` (search, visibility filter,
 * paging), `GET`, `PATCH` and `DELETE /api/jobs/:id`, with the server's rules (a private job of somebody else is a
 * 404, a public one is a 403 to change, unknown fields and over-long values are a 400 with a path, deleting needs a
 * known reason). `owned` are the caller's jobs; `others` belong to other people. A change is visible to the next `GET`.
 * Register it before any handler for `GET /api/jobs/:id` that should not win.
 */
export function fakeContributionsServer(owned: readonly Job[], others: readonly Job[] = []) {
  const store = new Map(owned.map((job) => [job.id, { ...job, isOwner: true }]))
  const removed = new Map<string, FakeDeletionReason>()
  const mineRequests: URL[] = []
  const detailRequests: string[] = []
  const patches: { id: string; body: Record<string, unknown> }[] = []
  const deletes: { id: string; reason: string | null }[] = []
  /** Awaited before a PATCH is answered: a test holds the answer back to look at the screen in between. */
  const hooks: { beforePatch?: (id: string) => Promise<void> | void } = {}
  /** Job ids whose PATCH or DELETE is refused with a 500. */
  const refuse = new Set<string>()
  let clock = 0
  const tick = () => new Date(Date.UTC(2026, 11, 16, 10, 0, 0) + ++clock * 1000).toISOString()

  const handlers = [
    http.get('*/api/jobs/mine', ({ request }) => {
      const url = new URL(request.url)
      mineRequests.push(url)
      const visibility = url.searchParams.get('visibility')
      if (visibility !== null && visibility !== 'PUBLIC' && visibility !== 'PRIVATE' && visibility !== 'COMMUNITY') {
        return validation({ path: 'visibility', message: 'Invalid option' })
      }
      const words = (url.searchParams.get('q') ?? '').toLowerCase().split(/\s+/).filter(Boolean).slice(0, 5)
      const page = Number(url.searchParams.get('page') ?? 1)
      const limit = Number(url.searchParams.get('limit') ?? 20)
      const matching = [...store.values()]
        .filter((job) => !visibility || job.visibility === visibility)
        .filter((job) => {
          const text = [job.title, job.company, job.location ?? '', job.description ?? '', ...job.skills].join(' ').toLowerCase()
          return words.every((word) => text.includes(word))
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
      const jobs = matching.slice((page - 1) * limit, page * limit).map((job) => ({ ...job, description: null }))
      const totalPages = Math.ceil(matching.length / limit)
      return HttpResponse.json({ success: true, data: { jobs, pagination: { page, limit, total: matching.length, totalPages } } })
    }),

    http.get('*/api/jobs/:id', ({ params }) => {
      const id = String(params.id)
      detailRequests.push(id)
      const mine = store.get(id)
      if (mine) return HttpResponse.json({ success: true, data: { job: mine } })
      const other = others.find((job) => job.id === id)
      if (other && other.visibility === 'PUBLIC') return HttpResponse.json({ success: true, data: { job: { ...other, isOwner: false } } })
      return notFoundEnvelope()
    }),

    http.patch('*/api/jobs/:id', async ({ params, request }) => {
      const id = String(params.id)
      const body = (await request.json()) as Record<string, unknown>
      patches.push({ id, body })
      await hooks.beforePatch?.(id)
      if (refuse.has(id)) return serverErrorEnvelope()
      const job = store.get(id)
      if (!job) {
        const other = others.find((candidate) => candidate.id === id)
        return other && other.visibility === 'PUBLIC' ? forbidden() : notFoundEnvelope()
      }

      const keys = Object.keys(body)
      if (keys.length === 0) return validation({ path: '', message: 'At least one field is required' })
      const unknown = keys.filter((key) => !ALLOWED.has(key))
      if (unknown.length > 0) return validation(...unknown.map((key) => ({ path: '', message: `Unrecognized key: "${key}"` })))

      const problems: { path: string; message: string }[] = []
      const next = { ...job }
      for (const field of ['title', 'company'] as const) {
        if (!(field in body)) continue
        const value = typeof body[field] === 'string' ? body[field].trim() : null
        if (!value) problems.push({ path: field, message: `${field} is required` })
        else if (value.length > MAX[field]) problems.push({ path: field, message: `${field} is too long` })
        else next[field] = value
      }
      for (const field of ['sourceUrl', 'applicationUrl'] as const) {
        if (!(field in body)) continue
        const raw = body[field]
        const value = typeof raw === 'string' ? raw.trim() : null
        if (value === null && field === 'sourceUrl') problems.push({ path: field, message: 'Required' })
        else if (value !== null && value !== '' && (value.length > 2048 || !isHttpUrl(value))) {
          problems.push({ path: field, message: 'Must be a valid http(s) URL without embedded credentials' })
        } else if (field === 'sourceUrl') next.sourceUrl = value ?? job.sourceUrl
        else next.applicationUrl = value || null
      }
      for (const field of TEXT_FIELDS) {
        if (!(field in body)) continue
        const raw = body[field]
        const value = typeof raw === 'string' ? raw.trim() : null
        if (value !== null && value.length > MAX[field]) problems.push({ path: field, message: `${field} is too long` })
        else next[field] = value || null
      }
      if ('department' in body) {
        const value = body.department
        if (value === null) next.department = null
        else if (typeof value === 'string' && (JOB_DEPARTMENT_CODES as readonly string[]).includes(value)) {
          next.department = value as Job['department']
        } else problems.push({ path: 'department', message: 'Invalid option' })
      }
      if ('skills' in body) {
        const skills = Array.isArray(body.skills) ? (body.skills as unknown[]) : null
        if (!skills || skills.length > 30) problems.push({ path: 'skills', message: 'Up to 30 skills' })
        else {
          const seen = new Set<string>()
          const kept: string[] = []
          skills.forEach((skill, index) => {
            const text = typeof skill === 'string' ? skill.trim() : ''
            if (text.length < 1 || text.length > 50) problems.push({ path: `skills.${index}`, message: 'Each skill is 1 to 50 characters' })
            else if (!seen.has(text.toLowerCase())) {
              seen.add(text.toLowerCase())
              kept.push(text)
            }
          })
          next.skills = kept
        }
      }
      if ('closingDate' in body) {
        const value = body.closingDate
        if (value === null) next.closingDate = null
        else if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value))) {
          next.closingDate = `${value}T00:00:00.000Z`
        } else problems.push({ path: 'closingDate', message: 'Invalid date' })
      }
      if ('contactEmails' in body) {
        const emails = Array.isArray(body.contactEmails) ? (body.contactEmails as unknown[]) : null
        if (!emails || emails.length > 5 || emails.some((email) => typeof email !== 'string')) {
          problems.push({ path: 'contactEmails', message: 'Up to 5 valid emails' })
        } else {
          next.contactEmails = [...new Set(emails.map((email) => (email as string).trim().toLowerCase()).filter(Boolean))]
        }
      }
      if ('contactPhones' in body) {
        const phones = Array.isArray(body.contactPhones) ? (body.contactPhones as unknown[]) : null
        if (!phones || phones.length > 5 || phones.some((phone) => typeof phone !== 'string')) {
          problems.push({ path: 'contactPhones', message: 'Up to 5 valid phone numbers' })
        } else {
          const seen = new Set<string>()
          const kept: string[] = []
          for (const phone of phones) {
            const text = (phone as string).trim().replace(/\s+/g, ' ')
            const digits = text.replace(/\D/g, '')
            if (!seen.has(digits)) {
              seen.add(digits)
              kept.push(text)
            }
          }
          next.contactPhones = kept
        }
      }
      if ('visibility' in body) {
        const ids = Array.isArray(body.communityIds) ? (body.communityIds as string[]) : []
        if (body.visibility === 'PUBLIC' || body.visibility === 'PRIVATE') {
          next.visibility = body.visibility
          next.communities = []
        } else if (body.visibility === 'COMMUNITY' && ids.length > 0) {
          next.visibility = 'COMMUNITY'
          next.communities = ids.map((communityId) => ({ id: communityId, name: `Community ${communityId.slice(0, 2)}` }))
        }
        else problems.push({ path: 'visibility', message: 'Invalid option' })
      }
      if ('communityIds' in body && body.visibility !== 'COMMUNITY') problems.push({ path: 'communityIds', message: 'Send visibility' })
      if (problems.length > 0) return validation(...problems)

      next.updatedAt = tick()
      store.set(id, next)
      return HttpResponse.json({ success: true, data: { job: next } })
    }),

    http.delete('*/api/jobs/:id', ({ params, request }) => {
      const id = String(params.id)
      const reason = new URL(request.url).searchParams.get('reason')
      deletes.push({ id, reason })
      if (reason !== null && reason !== 'REMOVED_BY_CREATOR' && reason !== 'FAKE_OR_MISLEADING') {
        return validation({ path: 'reason', message: 'Invalid option' })
      }
      if (refuse.has(id)) return serverErrorEnvelope()
      if (!store.has(id)) {
        const other = others.find((candidate) => candidate.id === id)
        return other && other.visibility === 'PUBLIC' && !removed.has(id) ? forbidden() : notFoundEnvelope()
      }
      store.delete(id)
      removed.set(id, reason === 'FAKE_OR_MISLEADING' ? 'FAKE_OR_MISLEADING' : 'REMOVED_BY_CREATOR')
      return HttpResponse.json({ success: true, data: { deleted: true } })
    }),
  ]

  return { handlers, store, removed, mineRequests, detailRequests, patches, deletes, hooks, refuse }
}

/**
 * `count` of the caller's own jobs, newest first like the server's list: "Job 1" is the newest. `visibilityOf` picks
 * each job's visibility from its position (default: all public).
 */
export function makeOwnedJobs(count: number, visibilityOf: (index: number) => Job['visibility'] = () => 'PUBLIC'): Job[] {
  return Array.from({ length: count }, (_, index) => ({
    ...makeJob({
      id: (index + 1).toString(16).padStart(24, '0'),
      title: `Job ${index + 1}`,
      company: `Company ${index + 1}`,
      description: `Description of job ${index + 1}`,
      visibility: visibilityOf(index),
      createdAt: new Date(Date.UTC(2026, 11, 15, 12) - index * 3_600_000).toISOString(),
      updatedAt: new Date(Date.UTC(2026, 11, 15, 12) - index * 3_600_000).toISOString(),
    }),
    isOwner: true,
  }))
}
