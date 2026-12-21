import { http, HttpResponse } from 'msw'
import type { JobPreferences, JobPreferencesInput, JobPreferencesState } from '@/features/job-preferences/job-preferences-api'

// Bodies follow docs/API.md "Job preferences".

/** Nothing saved yet. The default for every test that is not about job preferences. */
export const jobPreferencesNone = http.get('*/api/job-preferences', () => HttpResponse.json({ success: true, data: { preferences: null } }))

export function makeJobPreferences(overrides: Partial<JobPreferences> = {}): JobPreferences {
  return {
    roles: ['Backend developer'],
    skills: ['Node.js', 'MongoDB'],
    experienceYears: 0.5,
    summary: 'Final-year B.Tech student. Built a job tracker with Express.',
    locations: ['Bengaluru', 'Remote'],
    jobTypes: ['FULL_TIME', 'INTERNSHIP'],
    updatedAt: '2026-12-21T10:00:00.000Z',
    ...overrides,
  }
}

function cleanTags(values: readonly string[]): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const value of values) {
    const trimmed = value.trim()
    if (trimmed === '') continue
    const key = trimmed.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    result.push(trimmed)
  }
  return result
}

/** A small in-memory `/api/job-preferences` that follows the rules in docs/API.md. */
export function fakeJobPreferencesServer(initial: JobPreferences | null = null) {
  const state: JobPreferencesState = { preferences: initial }
  const saved: JobPreferencesInput[] = []
  const answer = () => HttpResponse.json({ success: true, data: state })
  const handlers = [
    http.get('*/api/job-preferences', answer),
    http.post('*/api/job-preferences', async ({ request }) => {
      const body = (await request.json()) as Partial<JobPreferencesInput>
      saved.push(body as JobPreferencesInput)
      const roles = cleanTags(body.roles ?? [])
      const skills = cleanTags(body.skills ?? [])
      if (roles.length === 0 && skills.length === 0) {
        return HttpResponse.json(
          {
            success: false,
            error: {
              code: 'VALIDATION_ERROR',
              message: 'Request validation failed',
              details: [{ path: 'roles', message: 'Add at least one role or skill.' }],
            },
          },
          { status: 400 },
        )
      }
      state.preferences = {
        roles,
        skills,
        experienceYears: body.experienceYears ?? null,
        summary: body.summary?.trim() ? body.summary.trim() : null,
        locations: cleanTags(body.locations ?? []),
        jobTypes: [...new Set(body.jobTypes ?? [])],
        updatedAt: '2026-12-21T10:00:00.000Z',
      }
      return answer()
    }),
    http.delete('*/api/job-preferences', () => {
      state.preferences = null
      return HttpResponse.json({ success: true, data: { deleted: true } })
    }),
  ]
  return { handlers, saved, state }
}
