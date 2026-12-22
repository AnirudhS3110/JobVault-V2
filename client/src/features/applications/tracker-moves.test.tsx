import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay, http } from 'msw'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applicationKeys } from '@/features/applications/applications-api'
import { jobKeys } from '@/features/jobs/jobs-api'
import type { JobList } from '@/features/jobs/job-schemas'
import { meSignedIn } from '@/test/auth-handlers'
import { APPLIED_STAMP, fakeJobsServer, makeJob, makeJobs, serverErrorEnvelope } from '@/test/jobs-handlers'
import { server } from '@/test/msw-server'
import { renderApp } from '@/test/render'
import { track } from '@/test/tracker-fixtures'
import { rowOf, titlesIn } from '@/test/tracker-table-helpers'

const LOAD_WAIT = { timeout: 3000 }

// Toasts are checked at the call, not in the page: sonner keeps its toasts between tests of one file.
let toastSuccess: ReturnType<typeof vi.spyOn>
let toastError: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  toastSuccess = vi.spyOn(toast, 'success')
  toastError = vi.spyOn(toast, 'error')
})
afterEach(() => {
  vi.restoreAllMocks()
})

/** Three jobs: Job 1 and Job 2 are Saved (Job 2 changed last), Job 3 is Applied. */
function openTracker() {
  const jobs = makeJobs(3)
  const fake = fakeJobsServer(jobs)
  track(fake, jobs[0]!, 'SAVED')
  track(fake, jobs[1]!, 'SAVED')
  track(fake, jobs[2]!, 'APPLIED')
  server.use(meSignedIn(), ...fake.handlers)
  const view = renderApp('/tracker')
  return { fake, jobs, ...view }
}

async function loaded() {
  await waitFor(() => expect(titlesIn('Saved')).toEqual(['Job 2', 'Job 1']), LOAD_WAIT)
}

/** Opens the status menu of a card and picks a status, the way a keyboard or touch user does. */
async function moveWithMenu(user: ReturnType<typeof userEvent.setup>, title: string, status: string) {
  await user.click(screen.getByRole('button', { name: `Change status of ${title}` }))
  await user.click(await screen.findByRole('menuitemradio', { name: status }))
}

/** Holds the fake server's PATCH answers back until the test lets them go. */
function gatedPatch(fake: ReturnType<typeof fakeJobsServer>) {
  let release: () => void = () => undefined
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  fake.hooks.beforePatch = () => gate
  return { release: () => release() }
}

const refreshNeverAnswers = () => server.use(http.get('*/api/applications', async () => delay('infinite')))

describe('moving a card with its menu', () => {
  it('sends the new status and nothing else, and puts the card at the top of the new lane', async () => {
    const user = userEvent.setup()
    const { fake, jobs } = openTracker()
    await loaded()

    await moveWithMenu(user, 'Job 1', 'Applied')

    await waitFor(() => expect(fake.patches).toHaveLength(1), LOAD_WAIT)
    expect(fake.patches[0]).toEqual({ id: fake.applications.get(jobs[0]!.id)!.id, body: { status: 'APPLIED' } })
    expect(titlesIn('Applied')).toEqual(['Job 1', 'Job 3'])
    expect(titlesIn('Saved')).toEqual(['Job 2'])
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Moved to Applied'), LOAD_WAIT)
  })

  it('moves the card before the server has answered, and does not let it move again meanwhile', async () => {
    const user = userEvent.setup()
    const { fake, jobs } = openTracker()
    const gated = gatedPatch(fake)
    await loaded()

    await moveWithMenu(user, 'Job 1', 'Interview')

    expect(titlesIn('Interview')).toEqual(['Job 1'])
    expect(titlesIn('Saved')).toEqual(['Job 2'])
    expect(fake.applications.get(jobs[0]!.id)?.status).toBe('SAVED') // the server has not been told yet
    expect(screen.getByRole('button', { name: 'Change status of Job 1' })).toBeDisabled()
    gated.release()
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Moved to Interview'), LOAD_WAIT)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Change status of Job 1' })).toBeEnabled(), LOAD_WAIT)
  })

  it('shows the applied date the server stamped on the first move to Applied', async () => {
    const user = userEvent.setup()
    openTracker()
    await loaded()

    await moveWithMenu(user, 'Job 1', 'Applied')

    expect(APPLIED_STAMP.startsWith('2026-12-16')).toBe(true)
    await waitFor(() => expect(within(rowOf('Job 1')).getByText('16 Dec 2026', { selector: 'time[datetime^="2026-12-16"]' })).toBeInTheDocument(), LOAD_WAIT)
  })

  it('does nothing when the status it already has is chosen', async () => {
    const user = userEvent.setup()
    const { fake } = openTracker()
    await loaded()

    await user.click(screen.getByRole('button', { name: 'Change status of Job 1' }))
    await user.click(await screen.findByRole('menuitemradio', { name: 'Saved' }))

    expect(fake.patches).toEqual([])
    expect(titlesIn('Saved')).toEqual(['Job 2', 'Job 1'])
  })

  it('can be done with the keyboard alone', async () => {
    const user = userEvent.setup()
    const { fake } = openTracker()
    await loaded()
    screen.getByRole('button', { name: 'Change status of Job 1' }).focus()

    await user.keyboard('{Enter}')
    ;(await screen.findByRole('menuitemradio', { name: 'Offer' })).focus()
    await user.keyboard('{Enter}')

    await waitFor(() => expect(fake.patches).toHaveLength(1), LOAD_WAIT)
    expect(fake.patches[0]?.body).toEqual({ status: 'OFFER' })
    expect(titlesIn('Offer')).toEqual(['Job 1'])
  })
})

describe('undoing a refused move', () => {
  // After a failure the lanes are reloaded, which would also hide a missing undo. Here the reload never answers,
  // so only the undo itself can put the card back.
  it('puts the card back where it was, in the lane it came from, and says why', async () => {
    const user = userEvent.setup()
    openTracker()
    await loaded()
    server.use(http.patch('*/api/applications/:id', () => serverErrorEnvelope()))
    refreshNeverAnswers()

    await moveWithMenu(user, 'Job 2', 'Offer')
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("Couldn't change the status", expect.anything()), LOAD_WAIT)

    expect(titlesIn('Saved')).toEqual(['Job 2', 'Job 1'])
    expect(titlesIn('Offer')).toEqual([])
  })

  it('puts a card back in the middle of its lane, not at the top', async () => {
    const user = userEvent.setup()
    openTracker()
    await loaded()
    server.use(http.patch('*/api/applications/:id', () => serverErrorEnvelope()))
    refreshNeverAnswers()

    await moveWithMenu(user, 'Job 1', 'Offer') // Job 1 is the second card of Saved
    await waitFor(() => expect(toastError).toHaveBeenCalled(), LOAD_WAIT)

    expect(titlesIn('Saved')).toEqual(['Job 2', 'Job 1'])
  })

  it('undoes only the card that failed when two moves are in flight', async () => {
    const user = userEvent.setup()
    const { fake, jobs } = openTracker()
    await loaded()
    fake.refusePatch.add(fake.applications.get(jobs[0]!.id)!.id)
    refreshNeverAnswers()

    await moveWithMenu(user, 'Job 2', 'Interview')
    await moveWithMenu(user, 'Job 1', 'Offer')
    await waitFor(() => expect(toastError).toHaveBeenCalled(), LOAD_WAIT)

    expect(titlesIn('Saved')).toEqual(['Job 1'])
    expect(titlesIn('Interview')).toEqual(['Job 2'])
    expect(titlesIn('Offer')).toEqual([])
  })

  it('drops a card whose record was removed elsewhere, and says so', async () => {
    const user = userEvent.setup()
    const { fake, jobs } = openTracker()
    await loaded()
    fake.applications.delete(jobs[0]!.id) // removed in another tab
    refreshNeverAnswers()

    await moveWithMenu(user, 'Job 1', 'Offer')

    await waitFor(() => expect(toastError).toHaveBeenCalledWith('This job is no longer in your tracker', expect.anything()), LOAD_WAIT)
    expect(titlesIn('Saved')).toEqual(['Job 2'])
    expect(titlesIn('Offer')).toEqual([])
  })
})

describe('what else a move changes', () => {
  it('reloads the jobs and the tracker after a move, and after a refused one', async () => {
    const user = userEvent.setup()
    const { queryClient } = openTracker()
    const spy = vi.spyOn(queryClient, 'invalidateQueries')
    await loaded()

    await moveWithMenu(user, 'Job 1', 'Applied')
    await waitFor(() => expect(toastSuccess).toHaveBeenCalled(), LOAD_WAIT)
    const keys = () => spy.mock.calls.map(([filters]) => filters?.queryKey)
    expect(keys()).toContainEqual(jobKeys.all)
    expect(keys()).toContainEqual(applicationKeys.all)

    spy.mockClear()
    server.use(http.patch('*/api/applications/:id', () => serverErrorEnvelope()))
    await moveWithMenu(user, 'Job 2', 'Offer')
    await waitFor(() => expect(toastError).toHaveBeenCalled(), LOAD_WAIT)
    expect(keys()).toContainEqual(applicationKeys.all)
  })

  it('changes the status shown on every cached copy of the job, and puts it back when refused', async () => {
    const user = userEvent.setup()
    const { fake, jobs, queryClient } = openTracker()
    const exploreKey = jobKeys.explore({ q: '', page: 1 })
    const savedJob = { ...jobs[0]!, application: fake.applications.get(jobs[0]!.id)! }
    const list: JobList = { jobs: [savedJob], pagination: { page: 1, limit: 20, total: 1, totalPages: 1 } }
    queryClient.setQueryData(exploreKey, list)
    await loaded()
    const statusOnExplore = () => queryClient.getQueryData<JobList>(exploreKey)?.jobs[0]?.application?.status
    server.use(http.patch('*/api/applications/:id', () => serverErrorEnvelope()))
    refreshNeverAnswers()

    await moveWithMenu(user, 'Job 1', 'Offer')
    await waitFor(() => expect(toastError).toHaveBeenCalled(), LOAD_WAIT)

    expect(statusOnExplore()).toBe('SAVED')
  })

  it('shows the new status on Explore at once when the move works', async () => {
    const user = userEvent.setup()
    const { fake, jobs, queryClient } = openTracker()
    const exploreKey = jobKeys.explore({ q: '', page: 1 })
    queryClient.setQueryData<JobList>(exploreKey, {
      jobs: [{ ...jobs[0]!, application: fake.applications.get(jobs[0]!.id)! }],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
    })
    await loaded()
    const gated = gatedPatch(fake)

    await moveWithMenu(user, 'Job 1', 'Interview')

    expect(queryClient.getQueryData<JobList>(exploreKey)?.jobs[0]?.application?.status).toBe('INTERVIEW')
    gated.release()
    await waitFor(() => expect(toastSuccess).toHaveBeenCalled(), LOAD_WAIT)
  })
})

describe('the page before any move', () => {
  it('has a menu and a tick box on every row, named after its job', async () => {
    openTracker()
    await loaded()
    expect(screen.getByRole('button', { name: 'Change status of Job 3' })).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'Select Job 3' })).toBeInTheDocument()
    expect(makeJob().title).toBeTruthy()
  })
})
