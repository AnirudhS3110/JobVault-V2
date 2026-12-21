import { http, HttpResponse } from 'msw'
import type { Resume, ResumeDraft, ResumeError, ResumeState } from '@/features/resume/resume-api'

// Bodies follow docs/API.md "Resume".

export const RESUME_MAX_BYTES = 5_242_880

/** The server cannot store or read resumes, so the feature is not shown. The default for every test that is not about it. */
export const resumeUnavailable = http.get('*/api/resume', () =>
  HttpResponse.json({ success: true, data: { available: false, resume: null } satisfies ResumeState }),
)

export function resumeError(status: number, code: string, message: string) {
  return HttpResponse.json({ success: false, error: { code, message } }, { status })
}

export const resumeFailureMessages: Record<string, string> = {
  AI_KEY_MISSING: 'The Gemini key was removed before your resume was read. Add a key in AI help, then read your resume again.',
  AI_KEY_REJECTED: 'Google refused your Gemini API key. Replace it in AI help, then read your resume again.',
  RATE_LIMITED: 'The limit for your Gemini API key was reached. Wait a little and read your resume again.',
  NOTHING_FOUND: 'No role or skill was found in this file. Check that it is a resume, or fill in your preferences by hand.',
  TIMEOUT: 'Reading your resume did not finish in time. Read it again or fill in your preferences by hand.',
  READ_FAILED: 'Reading your resume failed. Read it again or fill in your preferences by hand.',
  QUEUE_UNAVAILABLE: 'The service that reads resumes is temporarily unavailable. Try again later.',
}

export function makeResumeDraft(overrides: Partial<ResumeDraft> = {}): ResumeDraft {
  return {
    roles: ['Backend developer'],
    skills: ['Node.js', 'MongoDB'],
    experienceYears: 0.5,
    summary: 'Final-year B.Tech student. Built a job tracker with Express.',
    locations: [],
    jobTypes: [],
    ...overrides,
  }
}

export function makeResume(overrides: Partial<Resume> = {}): Resume {
  return {
    status: 'READY',
    sizeBytes: 184_320,
    uploadedAt: '2026-12-21T10:00:00.000Z',
    draft: null,
    error: null,
    ...overrides,
  }
}

export function makeResumeFailure(code: string, message = resumeFailureMessages[code] ?? 'Reading failed.'): Resume {
  return makeResume({ status: 'FAILED', error: { code, message } satisfies ResumeError })
}

function startsWithPdf(bytes: Uint8Array): boolean {
  const header = '%PDF-'
  if (bytes.byteLength < header.length) return false
  for (let index = 0; index < header.length; index += 1) {
    if (bytes[index] !== header.charCodeAt(index)) return false
  }
  return true
}

interface FakeResumeOptions {
  available?: boolean
  resume?: Resume | null
}

/**
 * A small in-memory version of `/api/resume` that follows docs/API.md. The state object is live, so a test can move
 * the resume to another status (for example from QUEUED to READY) between polls. Uploads keep the exact bytes and
 * Content-Type they received.
 */
export function fakeResumeServer({ available = true, resume = null }: FakeResumeOptions = {}) {
  const state: ResumeState = { available, resume }
  const uploads: { bytes: Uint8Array; contentType: string | null }[] = []
  const counts = { get: 0, read: 0, draftDelete: 0, remove: 0 }
  const answer = () => HttpResponse.json({ success: true, data: state })

  const handlers = [
    http.get('*/api/resume', () => {
      counts.get += 1
      return answer()
    }),
    http.post('*/api/resume', async ({ request }) => {
      const contentType = request.headers.get('content-type')
      const bytes = new Uint8Array(await request.arrayBuffer())
      uploads.push({ bytes, contentType })
      if (!state.available) return resumeError(503, 'RESUME_UNAVAILABLE', 'The service that reads resumes is temporarily unavailable.')
      if (contentType?.split(';')[0]?.trim().toLowerCase() !== 'application/pdf') {
        return resumeError(415, 'RESUME_TYPE_NOT_SUPPORTED', 'Only PDF files can be read.')
      }
      if (bytes.byteLength === 0 || !startsWithPdf(bytes)) {
        return resumeError(400, 'RESUME_INVALID', 'The file is empty or is not a PDF.')
      }
      if (bytes.byteLength > RESUME_MAX_BYTES) {
        return resumeError(413, 'RESUME_TOO_LARGE', 'A resume can be at most 5 MB.')
      }
      state.resume = makeResume({ status: 'QUEUED', sizeBytes: bytes.byteLength, draft: null, error: null })
      return HttpResponse.json({ success: true, data: state }, { status: 202 })
    }),
    http.post('*/api/resume/read', () => {
      counts.read += 1
      if (!state.available) return resumeError(503, 'RESUME_UNAVAILABLE', 'The service that reads resumes is temporarily unavailable.')
      if (!state.resume) return resumeError(404, 'NOT_FOUND', 'No resume is stored.')
      if (state.resume.status === 'QUEUED' || state.resume.status === 'PROCESSING') {
        return resumeError(409, 'RESUME_BUSY', 'Your resume is already being read.')
      }
      state.resume = { ...state.resume, status: 'QUEUED', draft: null, error: null }
      return HttpResponse.json({ success: true, data: state }, { status: 202 })
    }),
    http.delete('*/api/resume/draft', () => {
      counts.draftDelete += 1
      if (state.resume) state.resume = { ...state.resume, draft: null }
      return HttpResponse.json({ success: true, data: { deleted: true } })
    }),
    http.delete('*/api/resume', () => {
      counts.remove += 1
      state.resume = null
      return HttpResponse.json({ success: true, data: { deleted: true } })
    }),
  ]

  return { handlers, state, uploads, counts }
}

export type ResumeServer = ReturnType<typeof fakeResumeServer>
