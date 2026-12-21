import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse, type RequestHandler } from 'msw'
import type { QueryClient } from '@tanstack/react-query'
import { vi } from 'vitest'
import { dashboardKeys } from '@/features/dashboard/dashboard-api'
import { jobKeys } from '@/features/jobs/jobs-api'
import { fakeAiKeyServer, makeAiKey } from '@/test/ai-key-handlers'
import { meSignedIn } from '@/test/auth-handlers'
import { fakeExtractionServer, NEW_JOB_ID } from '@/test/extraction-handlers'
import { makeJob } from '@/test/jobs-handlers'
import { server } from '@/test/msw-server'
import { renderApp } from '@/test/render'

export const LOAD_WAIT = { timeout: 4000 }

/**
 * Fake timers that also follow the real clock, so Testing Library's `findBy` still works while the polling pauses
 * (2 s and more) are jumped over with `advance`. Restore with `vi.useRealTimers()` (the files do it in `afterEach`).
 */
export function startClock() {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  return userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) })
}

/** Moves the clock forward and lets the answers that were waiting for it arrive. */
export async function advance(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms)
}

/** The page a successful add lands on: `GET /api/jobs/:id` for the new job. */
export const newJobPage = http.get('*/api/jobs/:id', ({ params }) =>
  params.id === NEW_JOB_ID
    ? HttpResponse.json({ success: true, data: { job: makeJob({ id: NEW_JOB_ID, title: 'The new job', isOwner: true }) } })
    : HttpResponse.json({ success: false, error: { code: 'NOT_FOUND', message: 'Job not found' } }, { status: 404 }),
)

/**
 * Opens the Add job page at `path` against a fake extraction server (and the page a saved job leads to). Reading links
 * needs a Gemini key, so the person starts with a working one; pass `aiKeyHandlers` for any other state of it.
 */
export function openAddJob(
  path = '/jobs/new',
  options: Parameters<typeof fakeExtractionServer>[0] = {},
  /** Runs before the page renders, to put tasks in the fake server (a reload, a shared link). */
  prepare?: (fake: ReturnType<typeof fakeExtractionServer>) => void,
  aiKeyHandlers: readonly RequestHandler[] = fakeAiKeyServer(makeAiKey()).handlers,
) {
  const fake = fakeExtractionServer(options)
  prepare?.(fake)
  server.use(meSignedIn(), ...aiKeyHandlers, ...fake.handlers, newJobPage)
  const view = renderApp(path)
  return { fake, ...view }
}

export async function submitLink(user: ReturnType<typeof userEvent.setup>, url: string) {
  await user.type(await screen.findByLabelText('Link to the job posting', undefined, LOAD_WAIT), url)
  await user.click(screen.getByRole('button', { name: 'Read the posting' }))
}

/** Waits until the review form (a finished draft) is on screen. */
export async function reviewForm() {
  return screen.findByRole('heading', { name: 'Check the details' }, LOAD_WAIT)
}

export const waitUntil = (check: () => void) => waitFor(check, LOAD_WAIT)

/**
 * Puts a finished copy of the dashboard and of Explore in the cache (nothing is watching them), and returns what to
 * ask afterwards: did adding a job mark them out of date, so the next visit loads them again?
 */
export function watchCaches(queryClient: QueryClient) {
  const explore = jobKeys.explore({ q: '', page: 1 })
  queryClient.setQueryData(dashboardKeys.all, { counts: {}, applicationsByStatus: {} })
  queryClient.setQueryData(explore, { jobs: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 0 } })
  return {
    dashboardOutOfDate: () => queryClient.getQueryState(dashboardKeys.all)?.isInvalidated === true,
    exploreOutOfDate: () => queryClient.getQueryState(explore)?.isInvalidated === true,
  }
}
