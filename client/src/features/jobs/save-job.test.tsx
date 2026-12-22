import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay, http, HttpResponse } from 'msw'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applicationKeys } from '@/features/applications/applications-api'
import { jobKeys } from '@/features/jobs/jobs-api'
import { meSignedIn } from '@/test/auth-handlers'
import { server } from '@/test/msw-server'
import { renderApp } from '@/test/render'
import { fakeJobsServer, JOB_ID, makeJob, saveFails, unsaveFails } from '@/test/jobs-handlers'
import type { JobApplication } from '@/features/jobs/job-schemas'

const LOAD_WAIT = { timeout: 3000 }

// Toasts are checked at the call, not in the page: sonner keeps its toasts between tests of one file, so text in
// the page could come from an earlier test.
let toastSuccess: ReturnType<typeof vi.spyOn>
let toastError: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  toastSuccess = vi.spyOn(toast, 'success')
  toastError = vi.spyOn(toast, 'error')
})
afterEach(() => {
  vi.restoreAllMocks()
})
const saidSuccess = (text: string) => waitFor(() => expect(toastSuccess).toHaveBeenCalledWith(text), LOAD_WAIT)
const saidError = (title: string) => waitFor(() => expect(toastError).toHaveBeenCalledWith(title, expect.anything()), LOAD_WAIT)
const APP_ID = 'a'.repeat(24)

/** Un-saving always asks first (docs/DECISIONS.md R3): answer the question with "Remove from tracker". */
const confirmRemoval = async (user: ReturnType<typeof userEvent.setup>) =>
  user.click(await screen.findByRole('button', { name: 'Remove from tracker' }))

function openExplore(application: JobApplication | null = null) {
  const fake = fakeJobsServer([makeJob({ title: 'Backend Engineer', application })])
  server.use(meSignedIn(), ...fake.handlers)
  const view = renderApp('/explore')
  return { fake, ...view }
}

const row = async () => {
  const list = await screen.findByRole('list', { name: 'Jobs' }, LOAD_WAIT)
  return within(within(list).getAllByRole('listitem')[0] as HTMLElement)
}

/** A POST /applications that answers only when the test lets it, to look at the screen in between. */
function gatedSave() {
  let release: () => void = () => undefined
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  const handler = http.post('*/api/applications', async () => {
    await gate
    return HttpResponse.json({ success: true, data: { application: { id: APP_ID, status: 'SAVED' } } }, { status: 201 })
  })
  return { handler, release: () => release() }
}

describe('saving a job from Explore', () => {
  it('shows the job as saved at once, before the server has answered', async () => {
    const user = userEvent.setup()
    const { fake } = openExplore()
    const gated = gatedSave()
    server.use(gated.handler)
    const item = await row()

    await user.click(item.getByRole('button', { name: 'Save Backend Engineer' }))

    expect(item.getByRole('button', { name: 'Unsave Backend Engineer' })).toBeInTheDocument()
    expect(item.getByText('Saved')).toBeInTheDocument()
    expect(fake.applications.size).toBe(0)
    gated.release()
    await saidSuccess('Saved to your tracker')
  })

  it('sends the job id and nothing else, and keeps the result after the list reloads', async () => {
    const user = userEvent.setup()
    const { fake } = openExplore()
    const item = await row()

    await user.click(item.getByRole('button', { name: 'Save Backend Engineer' }))

    await waitFor(() => expect(fake.saves).toEqual([JOB_ID]), LOAD_WAIT)
    await waitFor(() => expect(fake.listRequests.length).toBeGreaterThan(1), LOAD_WAIT)
    expect((await row()).getByRole('button', { name: 'Unsave Backend Engineer' })).toBeInTheDocument()
  })

  it('does not let the button be pressed again while the save is unanswered', async () => {
    const user = userEvent.setup()
    const { fake } = openExplore()
    const gated = gatedSave()
    server.use(gated.handler)
    const item = await row()
    await user.click(item.getByRole('button', { name: 'Save Backend Engineer' }))

    await user.click(item.getByRole('button', { name: 'Unsave Backend Engineer' }))

    expect(fake.deletes).toEqual([])
    expect(item.getByRole('button', { name: 'Unsave Backend Engineer' })).toHaveAttribute('aria-busy', 'true')
    gated.release()
    await saidSuccess('Saved to your tracker')
  })

  it('puts the button back and says so when the save fails', async () => {
    const user = userEvent.setup()
    openExplore()
    server.use(saveFails(500, 'INTERNAL_SERVER_ERROR'))
    const item = await row()

    await user.click(item.getByRole('button', { name: 'Save Backend Engineer' }))

    await saidError("Couldn't save this job")
    expect(item.getByRole('button', { name: 'Save Backend Engineer' })).toBeInTheDocument()
    expect(item.queryByText('Saved')).not.toBeInTheDocument()
  })

  it('says the job is no longer available when the server answers 404, and puts the button back', async () => {
    const user = userEvent.setup()
    openExplore()
    server.use(saveFails(404, 'NOT_FOUND'))
    const item = await row()

    await user.click(item.getByRole('button', { name: 'Save Backend Engineer' }))

    await saidError('This job is no longer available')
    expect(item.getByRole('button', { name: 'Save Backend Engineer' })).toBeInTheDocument()
  })

  it('undoes only the failed job when two saves are in flight', async () => {
    const user = userEvent.setup()
    const second = makeJob({ id: 'b'.repeat(24), title: 'Data Analyst' })
    const fake = fakeJobsServer([makeJob({ title: 'Backend Engineer' }), second])
    server.use(
      meSignedIn(),
      http.post('*/api/applications', async ({ request }) => {
        const { jobId } = (await request.json()) as { jobId: string }
        if (jobId === second.id) {
          return HttpResponse.json({ success: false, error: { code: 'INTERNAL_SERVER_ERROR', message: 'x' } }, { status: 500 })
        }
        fake.applications.set(jobId, { id: APP_ID, status: 'SAVED' })
        return HttpResponse.json({ success: true, data: { application: { id: APP_ID, status: 'SAVED' } } }, { status: 201 })
      }),
      ...fake.handlers,
    )
    renderApp('/explore')
    await screen.findByRole('list', { name: 'Jobs' }, LOAD_WAIT)

    await user.click(screen.getByRole('button', { name: 'Save Backend Engineer' }))
    await user.click(screen.getByRole('button', { name: 'Save Data Analyst' }))

    await saidError("Couldn't save this job")
    expect(screen.getByRole('button', { name: 'Save Data Analyst' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Unsave Backend Engineer' })).toBeInTheDocument()
  })

  it('refreshes the jobs and the tracker after a save, and after a failed one', async () => {
    const user = userEvent.setup()
    const { queryClient } = openExplore()
    const spy = vi.spyOn(queryClient, 'invalidateQueries')
    const item = await row()

    await user.click(item.getByRole('button', { name: 'Save Backend Engineer' }))
    await saidSuccess('Saved to your tracker')

    const keys = spy.mock.calls.map(([filters]) => filters?.queryKey)
    expect(keys).toContainEqual(jobKeys.all)
    expect(keys).toContainEqual(applicationKeys.all)

    spy.mockClear()
    server.use(unsaveFails(500, 'INTERNAL_SERVER_ERROR'))
    await user.click((await row()).getByRole('button', { name: 'Unsave Backend Engineer' }))
    await confirmRemoval(user)
    await saidError("Couldn't remove this job from your tracker")
    expect(spy.mock.calls.map(([filters]) => filters?.queryKey)).toContainEqual(applicationKeys.all)
  })

  it('treats a 200 for a job that was already tracked as saved', async () => {
    const user = userEvent.setup()
    const { fake } = openExplore()
    const item = await row()
    fake.applications.set(JOB_ID, { id: APP_ID, status: 'SAVED' })

    // The page still shows the old state; the server already has the record and answers 200.
    await user.click(item.getByRole('button', { name: 'Save Backend Engineer' }))

    await saidSuccess('Saved to your tracker')
    expect((await row()).getByRole('button', { name: 'Unsave Backend Engineer' })).toBeInTheDocument()
  })
})

describe('the link to the tracker', () => {
  it('opens the record in the tracker once the save is answered, and not before', async () => {
    const user = userEvent.setup()
    const { fake } = openExplore()
    const gated = gatedSave()
    server.use(gated.handler)
    const item = await row()

    await user.click(item.getByRole('button', { name: 'Save Backend Engineer' }))
    expect(item.queryByRole('link', { name: /Open in tracker/ })).not.toBeInTheDocument()
    fake.applications.set(JOB_ID, { id: APP_ID, status: 'SAVED' }) // what the gated answer stands for
    gated.release()

    const link = await waitFor(() => item.getByRole('link', { name: /Open in tracker/ }), LOAD_WAIT)
    expect(link).toHaveAttribute('href', `/tracker?application=${APP_ID}`)
  })

  it('is not there for a job that is not saved', async () => {
    openExplore()
    expect((await row()).queryByRole('link', { name: /Open in tracker/ })).not.toBeInTheDocument()
  })

  it('goes to the tracker with that record open', async () => {
    const user = userEvent.setup()
    const { fake, router } = openExplore({ id: APP_ID, status: 'APPLIED' })
    fake.records.set(APP_ID, { notes: 'n', appliedAt: null, savedAt: '2026-12-01T00:00:00.000Z', statusUpdatedAt: '2026-12-01T00:00:00.000Z' })
    const item = await row()

    await user.click(item.getByRole('link', { name: /Open in tracker/ }))

    expect(router.state.location.pathname).toBe('/tracker')
    expect(router.state.location.search).toBe(`?application=${APP_ID}`)
    expect(await screen.findByRole('dialog', {}, LOAD_WAIT)).toBeInTheDocument()
  })
})

describe('undoing a refused change before the list refreshes', () => {
  // After a failure the list is refetched, which would also hide a missing undo. Here the refresh never
  // answers, so only the undo itself can put the old state back.
  const refreshNeverAnswers = () => server.use(http.get('*/api/jobs', async () => delay('infinite')))

  it('un-does a refused save', async () => {
    const user = userEvent.setup()
    openExplore()
    const item = await row()
    server.use(saveFails(500, 'INTERNAL_SERVER_ERROR'))
    refreshNeverAnswers()

    await user.click(item.getByRole('button', { name: 'Save Backend Engineer' }))
    await saidError("Couldn't save this job")

    expect(item.getByRole('button', { name: 'Save Backend Engineer' })).toBeInTheDocument()
    expect(item.queryByText('Saved')).not.toBeInTheDocument()
  })

  it('un-does a refused un-save, with the same status', async () => {
    const user = userEvent.setup()
    openExplore({ id: APP_ID, status: 'SAVED' })
    const item = await row()
    server.use(unsaveFails(500, 'INTERNAL_SERVER_ERROR'))
    refreshNeverAnswers()

    await user.click(item.getByRole('button', { name: 'Unsave Backend Engineer' }))
    await confirmRemoval(user)
    await saidError("Couldn't remove this job from your tracker")

    expect(item.getByRole('button', { name: 'Unsave Backend Engineer' })).toBeInTheDocument()
    expect(item.getByText('Saved')).toBeInTheDocument()
  })
})

describe('un-saving a job from Explore', () => {
  it('asks first even when the job is only Saved (it may have notes), then removes it using the id of its record', async () => {
    const user = userEvent.setup()
    const { fake } = openExplore({ id: APP_ID, status: 'SAVED' })
    const item = await row()

    await user.click(item.getByRole('button', { name: 'Unsave Backend Engineer' }))

    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText(/marked Saved/)).toBeInTheDocument()
    expect(within(dialog).getByText(/any notes and dates/)).toBeInTheDocument()
    expect(fake.deletes).toEqual([])
    await confirmRemoval(user)
    expect(item.getByRole('button', { name: 'Save Backend Engineer' })).toBeInTheDocument()
    await waitFor(() => expect(fake.deletes).toEqual([APP_ID]), LOAD_WAIT)
    await saidSuccess('Removed from your tracker')
  })

  it('asks first when the job has moved past Saved, and says what is lost', async () => {
    const user = userEvent.setup()
    const { fake } = openExplore({ id: APP_ID, status: 'INTERVIEW' })
    const item = await row()

    await user.click(item.getByRole('button', { name: 'Unsave Backend Engineer' }))

    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText(/marked Interview/)).toBeInTheDocument()
    expect(within(dialog).getByText(/deletes that status and any notes and dates/)).toBeInTheDocument()
    expect(fake.deletes).toEqual([])
    expect(item.getByText('Interview')).toBeInTheDocument()
  })

  it('keeps the job when the question is cancelled', async () => {
    const user = userEvent.setup()
    const { fake } = openExplore({ id: APP_ID, status: 'APPLIED' })
    const item = await row()
    await user.click(item.getByRole('button', { name: 'Unsave Backend Engineer' }))

    await user.click(await screen.findByRole('button', { name: 'Cancel' }))

    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(fake.deletes).toEqual([])
    expect(item.getByRole('button', { name: 'Unsave Backend Engineer' })).toBeInTheDocument()
  })

  it('removes the job after the question is confirmed', async () => {
    const user = userEvent.setup()
    const { fake } = openExplore({ id: APP_ID, status: 'OFFER' })
    const item = await row()
    await user.click(item.getByRole('button', { name: 'Unsave Backend Engineer' }))

    await user.click(await screen.findByRole('button', { name: 'Remove from tracker' }))

    await waitFor(() => expect(fake.deletes).toEqual([APP_ID]), LOAD_WAIT)
    expect(item.getByRole('button', { name: 'Save Backend Engineer' })).toBeInTheDocument()
  })

  it('brings the saved state back, with its status, when removing fails', async () => {
    const user = userEvent.setup()
    openExplore({ id: APP_ID, status: 'SAVED' })
    server.use(unsaveFails(500, 'INTERNAL_SERVER_ERROR'))
    const item = await row()

    await user.click(item.getByRole('button', { name: 'Unsave Backend Engineer' }))
    await confirmRemoval(user)

    await saidError("Couldn't remove this job from your tracker")
    expect(item.getByRole('button', { name: 'Unsave Backend Engineer' })).toBeInTheDocument()
    expect(item.getByText('Saved')).toBeInTheDocument()
  })

  it('treats a 404 as already removed: no error', async () => {
    const user = userEvent.setup()
    const { fake } = openExplore({ id: APP_ID, status: 'SAVED' })
    server.use(unsaveFails(404, 'NOT_FOUND'))
    const item = await row()
    fake.applications.clear() // removed in another tab

    await user.click(item.getByRole('button', { name: 'Unsave Backend Engineer' }))
    await confirmRemoval(user)

    await saidSuccess('Removed from your tracker')
    expect(toastError).not.toHaveBeenCalled()
    expect(item.getByRole('button', { name: 'Save Backend Engineer' })).toBeInTheDocument()
  })

  it('keeps keyboard focus on the same button when the state flips', async () => {
    const user = userEvent.setup()
    openExplore()
    const item = await row()
    const button = item.getByRole('button', { name: 'Save Backend Engineer' })
    act(() => button.focus())

    await user.keyboard('{Enter}')

    await waitFor(() => expect(item.getByRole('button', { name: 'Unsave Backend Engineer' })).toHaveFocus())
  })
})
