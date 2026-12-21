import { http, HttpResponse } from 'msw'
import type { Job } from '@/features/jobs/job-schemas'
import type { Match, MatchRun, MatchesState, Requirement } from '@/features/matches/matches-api'
import { makeJob, type FakeApplications } from '@/test/jobs-handlers'

// Bodies follow docs/API.md "Matches".

/** The server cannot store a key or start runs, so no run can be started. The default for tests that are not about matches. */
export const matchesUnavailable = http.get('*/api/matches', () =>
  HttpResponse.json({ success: true, data: { available: false, matches: [], run: null } satisfies MatchesState }),
)

export function matchesError(status: number, code: string, message: string) {
  return HttpResponse.json({ success: false, error: { code, message } }, { status })
}

export const matchFailureMessages: Record<string, string> = {
  AI_KEY_MISSING: 'The Gemini key was removed before the jobs were scored. Add a key in AI help, then find matches again.',
  AI_KEY_REJECTED: 'Google refused your Gemini key while scoring jobs. Replace it in AI help, then find matches again.',
  RATE_LIMITED: 'The limit for your Gemini key was reached. Wait a little and find matches again.',
  CANCELLED: 'Your job preferences were deleted, so the run stopped.',
  TIMEOUT: 'Scoring did not finish in time. Find matches again.',
  SCORING_FAILED: 'Scoring failed. Find matches again.',
  QUEUE_UNAVAILABLE: 'The matching service is temporarily unavailable. Try again later.',
}

export function makeRequirement(overrides: Partial<Requirement> = {}): Requirement {
  return { text: 'Node.js', importance: 'MUST', result: 'MET', ...overrides }
}

let jobCounter = 0

function nextJobId(): string {
  jobCounter += 1
  return jobCounter.toString(16).padStart(24, '0')
}

export function makeMatch(
  overrides: Partial<Omit<Match, 'job'>> & { job?: Partial<Job> } = {},
): Match {
  const { job: jobOverrides, ...rest } = overrides
  const job = makeJob({
    id: nextJobId(),
    description: null,
    ...jobOverrides,
  })
  return {
    job,
    score: 85,
    requirements: [makeRequirement()],
    limitedByExperience: false,
    outdated: false,
    scoredAt: '2026-12-21T10:00:00.000Z',
    ...rest,
  }
}

export function makeMatchRun(overrides: Partial<MatchRun> = {}): MatchRun {
  return {
    id: '665f1c2e9b1e8a0012345671',
    status: 'COMPLETED',
    consideredJobs: 100,
    totalJobs: 2,
    scoredJobs: 2,
    incomplete: false,
    error: null,
    createdAt: '2026-12-21T10:00:00.000Z',
    ...overrides,
  }
}

export interface FakeMatchesServerOptions {
  available?: boolean
  matches?: readonly Match[]
  run?: MatchRun | null
  /** Share the tracker map of a `fakeJobsServer`, so a save or un-save shows in the next `GET /api/matches`. */
  applications?: FakeApplications
  /** Jobs reported as considered when this fake starts a run (default 100). */
  startConsideredJobs?: number
}

/**
 * A small in-memory version of `/api/matches` and `/api/matches/runs` that follows docs/API.md. The state object is
 * live, so a test can move the run to another status or add matches between polls. Set `flags.nothingNew` to make
 * the next start answer `200` with `nothingNew: true`.
 */
export function fakeMatchesServer({
  available = true,
  matches = [],
  run = null,
  applications,
  startConsideredJobs = 100,
}: FakeMatchesServerOptions = {}) {
  const state: { available: boolean; matches: Match[]; run: MatchRun | null } = {
    available,
    matches: [...matches],
    run,
  }
  const flags = { nothingNew: false }
  const counts = { get: 0, start: 0 }
  let runCounter = 0

  const view = (match: Match): Match => ({
    ...match,
    job: {
      ...match.job,
      application: applications?.get(match.job.id) ?? match.job.application,
    },
  })

  const answer = (extra?: { nothingNew: true }) => ({
    success: true as const,
    data: {
      available: state.available,
      matches: state.matches.map(view),
      run: state.run,
      ...extra,
    } satisfies MatchesState,
  })

  const handlers = [
    http.get('*/api/matches', () => {
      counts.get += 1
      return HttpResponse.json(answer())
    }),
    http.post('*/api/matches/runs', () => {
      counts.start += 1
      if (!state.available) {
        return matchesError(503, 'MATCHING_UNAVAILABLE', 'Finding matches is temporarily unavailable.')
      }
      if (state.run && (state.run.status === 'QUEUED' || state.run.status === 'PROCESSING')) {
        return HttpResponse.json(answer())
      }
      if (flags.nothingNew) return HttpResponse.json(answer({ nothingNew: true }))
      runCounter += 1
      state.run = makeMatchRun({
        id: runCounter === 1 ? '665f1c2e9b1e8a0012345671' : `665f1c2e9b1e8a001234567${runCounter}`,
        status: 'QUEUED',
        consideredJobs: startConsideredJobs,
        totalJobs: 0,
        scoredJobs: 0,
        incomplete: false,
        error: null,
        createdAt: '2026-12-21T10:00:00.000Z',
      })
      return HttpResponse.json(answer(), { status: 202 })
    }),
  ]

  return { handlers, state, flags, counts }
}

export type MatchesServer = ReturnType<typeof fakeMatchesServer>
