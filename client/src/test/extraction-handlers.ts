import { http, HttpResponse } from 'msw'
import type { CapturedPost, ExtractedData, ExtractionTask } from '@/features/extraction/extraction-schemas'
import { makeJob } from '@/test/jobs-handlers'

// Bodies follow docs/API.md "Extraction". Ids are 24 hex characters, as the server issues them.

export const TASK_ID = '665f1c2e9b1e8a0012340001'
export const NEW_JOB_ID = '665f1c2e9b1e8a0012349999'
export const PAGE_URL = 'https://careers.example.com/jobs/backend-engineer'
/** A site the fake server refuses at submit time, like the real restricted list (the real names are never used in tests). */
export const RESTRICTED_URL = 'https://restricted.example/jobs/view/1'

export function makeDraft(overrides: Partial<ExtractedData> = {}): ExtractedData {
  return {
    title: 'Backend Engineer',
    company: 'Acme',
    department: null,
    description: 'Build APIs.\nSecond line.',
    applicationUrl: null,
    location: 'Remote',
    employmentType: null,
    experience: null,
    salary: null,
    internshipDuration: null,
    skills: ['Node.js'],
    closingDate: '2027-01-31T00:00:00.000Z',
    contactEmails: [],
    contactPhones: [],
    usedAi: false,
    ...overrides,
  }
}

/** A captured post as the extension sent it. */
export function makeCaptured(overrides: Partial<CapturedPost> = {}): CapturedPost {
  return {
    kind: 'POST',
    text: 'We are hiring a React Developer in Bengaluru.',
    cutOff: false,
    author: 'Asha R.',
    title: null,
    company: null,
    location: null,
    ...overrides,
  }
}

/** A task as the API returns it (docs/API.md); `status` and `stage` default to a freshly queued one. */
export function makeTask(overrides: Partial<ExtractionTask> = {}): ExtractionTask {
  return {
    id: TASK_ID,
    sourceUrl: PAGE_URL,
    status: 'QUEUED',
    stage: 'QUEUED',
    extractedData: null,
    error: null,
    jobId: null,
    origin: 'LINK',
    audience: 'UNKNOWN',
    captured: null,
    createdAt: '2026-12-16T10:00:00.000Z',
    expiresAt: '2026-12-17T10:00:00.000Z',
    ...overrides,
  }
}

export const STAGE_SCRIPT: readonly Pick<ExtractionTask, 'status' | 'stage'>[] = [
  { status: 'QUEUED', stage: 'QUEUED' },
  { status: 'PROCESSING', stage: 'URL_VALIDATED' },
  { status: 'PROCESSING', stage: 'OPENING_PAGE' },
  { status: 'PROCESSING', stage: 'EXTRACTING_METADATA' },
  { status: 'PROCESSING', stage: 'NORMALIZING' },
]

const CANT_READ = "This website can't be read. Enter the job details yourself and post it."
const NEEDS_KEY = 'Reading links needs a working Gemini key. Add one, or enter the details yourself.'
const NOT_FINISHED = 'Reading the link did not finish. Try again, or enter the details yourself.'
const NOT_AVAILABLE = 'Reading links is not available right now. Try again later, or enter the details yourself.'

/** The sentence the server sends for each code (docs/API.md "Extraction"). */
export const failureMessages: Record<string, string> = {
  SITE_RESTRICTED: CANT_READ,
  ACCESS_RESTRICTED: CANT_READ,
  URL_BLOCKED: CANT_READ,
  UNSUPPORTED_CONTENT: CANT_READ,
  PAGE_TIMEOUT: CANT_READ,
  NAVIGATION_FAILED: CANT_READ,
  JOB_LIST: 'This page lists several jobs. Open the one you want and paste its link, or enter the details yourself.',
  NOTHING_EXTRACTED: 'No job was found on this page. It may have closed. Enter the details yourself if you still want to add it.',
  AI_KEY_REQUIRED: NEEDS_KEY,
  AI_KEY_MISSING: NEEDS_KEY,
  AI_KEY_REJECTED: NEEDS_KEY,
  RATE_LIMITED: 'Your Gemini key has reached its limit. Try later, or enter the details yourself.',
  AI_UNAVAILABLE: 'The AI could not read this page just now. Try again, or enter the details yourself.',
  TASK_TIMEOUT: NOT_FINISHED,
  WORKER_ERROR: NOT_FINISHED,
  QUEUE_UNAVAILABLE: NOT_AVAILABLE,
  EXTRACTION_UNAVAILABLE: NOT_AVAILABLE,
}

export function errorEnvelope(status: number, code: string, message: string, details?: unknown) {
  return HttpResponse.json({ success: false, error: { code, message, ...(details === undefined ? {} : { details }) } }, { status })
}

export type ExtractionOutcome = { kind: 'completed'; data: ExtractedData } | { kind: 'failed'; code: string }

interface FakeExtractionOptions {
  /** How the task ends once the stage script is used up. */
  outcome?: ExtractionOutcome
  /** Polls that answer a stage each, before the outcome (default: the five stages). */
  script?: readonly Pick<ExtractionTask, 'status' | 'stage'>[]
}

/**
 * A small in-memory version of the extraction endpoints and `POST /api/jobs`. A task answers the next entry of the
 * script on every `GET`, then its outcome; confirming creates one job and a repeat returns the same one (200).
 * Like the real server it refuses unknown fields: a confirm body carrying `sourceUrl` is a 400.
 * Override one endpoint in a test with `server.use(...)` placed AFTER these handlers (the later call wins).
 */
export function fakeExtractionServer({ outcome = { kind: 'completed', data: makeDraft() }, script = STAGE_SCRIPT }: FakeExtractionOptions = {}) {
  const tasks = new Map<string, ExtractionTask>()
  const polls = new Map<string, number>()
  const submitted: string[] = []
  const pollRequests: string[] = []
  const confirms: { id: string; body: Record<string, unknown> }[] = []
  const created: Record<string, unknown>[] = []
  let sequence = 0

  const finalState = (task: ExtractionTask): ExtractionTask => {
    if (outcome.kind === 'completed') {
      return { ...task, status: 'COMPLETED', stage: 'COMPLETED', extractedData: outcome.data }
    }
    return {
      ...task,
      status: 'FAILED',
      stage: 'FAILED',
      error: { code: outcome.code, message: failureMessages[outcome.code] ?? 'Extraction failed.' },
    }
  }

  const answerFor = (id: string): ExtractionTask | undefined => {
    const task = tasks.get(id)
    if (!task) return undefined
    const count = polls.get(id) ?? 0
    polls.set(id, count + 1)
    const step = script[count]
    return step ? { ...task, ...step } : finalState(task)
  }

  const handlers = [
    http.post('*/api/extractions', async ({ request }) => {
      const body = (await request.json()) as { url?: string }
      const url = body.url ?? ''
      submitted.push(url)
      if (new URL(url).hostname === 'restricted.example') {
        return errorEnvelope(422, 'SITE_RESTRICTED', failureMessages.SITE_RESTRICTED ?? '', { manualEntry: true })
      }
      // An unfinished task for the same address is returned instead of a new one (200), like the real server.
      const running = [...tasks.values()].find((task) => task.sourceUrl === url && (polls.get(task.id) ?? 0) <= script.length)
      if (running) return HttpResponse.json({ success: true, data: { task: running } }, { status: 200 })
      sequence += 1
      const id = sequence === 1 ? TASK_ID : (TASK_ID.slice(0, -4) + sequence.toString(16).padStart(4, '0'))
      const task = makeTask({ id, sourceUrl: url })
      tasks.set(id, task)
      return HttpResponse.json({ success: true, data: { task } }, { status: 202 })
    }),
    http.get('*/api/extractions/:id', ({ params }) => {
      const id = String(params.id)
      pollRequests.push(id)
      const task = answerFor(id)
      if (!task) return errorEnvelope(404, 'NOT_FOUND', 'Extraction task not found')
      return HttpResponse.json({ success: true, data: { task } })
    }),
    http.post('*/api/extractions/:id/confirm', async ({ params, request }) => {
      const id = String(params.id)
      const body = (await request.json()) as Record<string, unknown>
      confirms.push({ id, body })
      const task = tasks.get(id)
      if (!task) return errorEnvelope(404, 'NOT_FOUND', 'Extraction task not found')
      if (task.sourceUrl !== null && 'sourceUrl' in body) {
        return errorEnvelope(400, 'VALIDATION_ERROR', 'Request validation failed', [
          { path: 'sourceUrl', message: 'This task already has its link.' },
        ])
      }
      if (task.sourceUrl === null && !('sourceUrl' in body)) {
        return errorEnvelope(400, 'VALIDATION_ERROR', 'Request validation failed', [
          { path: 'sourceUrl', message: 'This post needs a link before it can be saved.' },
        ])
      }
      if (task.audience === 'LIMITED' && body.visibility !== 'PRIVATE') {
        return errorEnvelope(409, 'POST_NOT_PUBLIC', 'This post is not public on LinkedIn, so it can only be saved as private.')
      }
      const shared = body.visibility === 'COMMUNITY' && Array.isArray(body.communityIds) && body.communityIds.length > 0
      if (body.visibility !== 'PUBLIC' && body.visibility !== 'PRIVATE' && !shared) {
        return errorEnvelope(400, 'VALIDATION_ERROR', 'Request validation failed', [{ path: 'visibility', message: 'Invalid option' }])
      }
      const repeat = task.jobId !== null && task.jobId !== undefined
      tasks.set(id, { ...task, jobId: NEW_JOB_ID })
      const sourceUrl = typeof body.sourceUrl === 'string' ? body.sourceUrl : task.sourceUrl
      if (!sourceUrl) {
        return errorEnvelope(400, 'VALIDATION_ERROR', 'Request validation failed', [{ path: 'sourceUrl', message: 'A link is required.' }])
      }
      const job = makeJob({ ...(body as object), id: NEW_JOB_ID, sourceUrl, isOwner: true, description: typeof body.description === 'string' && body.description !== '' ? body.description : null })
      return HttpResponse.json({ success: true, data: { job } }, { status: repeat ? 200 : 201 })
    }),
    http.post('*/api/jobs', async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>
      created.push(body)
      const job = makeJob({ ...(body as object), id: NEW_JOB_ID, isOwner: true, description: typeof body.description === 'string' && body.description !== '' ? body.description : null })
      return HttpResponse.json({ success: true, data: { job } }, { status: 201 })
    }),
  ]

  return {
    handlers,
    submitted,
    pollRequests,
    confirms,
    created,
    /** Puts a task in the fake server as if it had been started earlier (a reload, a shared link). */
    seed(task: ExtractionTask, pollsAnswered = script.length) {
      tasks.set(task.id, task)
      polls.set(task.id, pollsAnswered)
    },
  }
}
