import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http } from 'msw'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applicationKeys } from '@/features/applications/applications-api'
import { meSignedIn } from '@/test/auth-handlers'
import { fakeJobsServer, makeJob, notFoundEnvelope, serverErrorEnvelope } from '@/test/jobs-handlers'
import { server } from '@/test/msw-server'
import { renderApp } from '@/test/render'
import { appId, track } from '@/test/tracker-fixtures'

const LOAD_WAIT = { timeout: 3000 }
const ID = appId(1)

let toastSuccess: ReturnType<typeof vi.spyOn>
let toastError: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  toastSuccess = vi.spyOn(toast, 'success')
  toastError = vi.spyOn(toast, 'error')
})
afterEach(() => {
  vi.restoreAllMocks()
})

function openTracker(options: { gone?: { state: 'HIDDEN_BY_POSTER' | 'REMOVED'; reason: string | null }; path?: string } = {}) {
  const job = makeJob({ title: 'Backend Engineer' })
  const fake = fakeJobsServer([job])
  track(fake, job, 'INTERVIEW', { id: ID, notes: 'keep?' })
  if (options.gone) fake.unavailable.set(job.id, options.gone)
  server.use(meSignedIn(), ...fake.handlers)
  const view = renderApp(options.path ?? '/tracker')
  return { fake, job, ...view }
}

const cardMenu = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(await screen.findByRole('button', { name: /^Change status of/ }, LOAD_WAIT))
  await user.click(await screen.findByRole('menuitem', { name: 'Remove from tracker' }))
}

describe('removing a record', () => {
  it('asks first, says what is lost and that the job can be saved again, then removes it', async () => {
    const user = userEvent.setup()
    const { fake } = openTracker()
    await cardMenu(user)

    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText(/You can save the job again from Explore/)).toBeInTheDocument()
    expect(within(dialog).getByText(/deletes its status, notes and dates/)).toBeInTheDocument()
    expect(fake.deletes).toEqual([])

    await user.click(within(dialog).getByRole('button', { name: 'Remove from tracker' }))

    await waitFor(() => expect(fake.deletes).toEqual([ID]), LOAD_WAIT)
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Removed from your tracker'), LOAD_WAIT)
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Backend Engineer' })).not.toBeInTheDocument(), LOAD_WAIT)
    expect(await screen.findByRole('heading', { name: 'Nothing in your tracker yet' }, LOAD_WAIT)).toBeInTheDocument()
  })

  it('keeps the record when the question is cancelled', async () => {
    const user = userEvent.setup()
    const { fake } = openTracker()
    await cardMenu(user)

    await user.click(await screen.findByRole('button', { name: 'Cancel' }))

    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(fake.deletes).toEqual([])
    expect(screen.getByRole('link', { name: 'Backend Engineer' })).toBeInTheDocument()
  })

  it.each([
    ['Escape', async (user: ReturnType<typeof userEvent.setup>) => user.keyboard('{Escape}')],
    ['the Cancel button', async (user: ReturnType<typeof userEvent.setup>) => user.click(await screen.findByRole('button', { name: 'Cancel' }))],
  ])('puts focus back on the card menu button when the question is cancelled with %s', async (_how, cancel) => {
    const user = userEvent.setup()
    openTracker()
    await cardMenu(user)
    await screen.findByRole('alertdialog')

    await cancel(user)

    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    // The menu item that opened the question is gone by then, so focus has to be given back to the menu button.
    await waitFor(() => expect(screen.getByRole('button', { name: /^Change status of/ })).toHaveFocus())
  })

  it.each([
    ['hidden by its poster', { state: 'HIDDEN_BY_POSTER', reason: null } as const],
    ['removed by its poster', { state: 'REMOVED', reason: 'REMOVED_BY_CREATOR' } as const],
  ])('warns that a job %s cannot be saved again', async (_name, gone) => {
    const user = userEvent.setup()
    openTracker({ gone })
    await cardMenu(user)

    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText(/can't save this job again/)).toBeInTheDocument()
    expect(within(dialog).queryByText(/You can save the job again/)).not.toBeInTheDocument()
  })

  it('removes from the sheet and closes it', async () => {
    const user = userEvent.setup()
    const { fake, router } = openTracker({ path: `/tracker?application=${ID}` })
    const sheet = await screen.findByRole('dialog', {}, LOAD_WAIT)

    await user.click(await within(sheet).findByRole('button', { name: 'Remove from tracker' }, LOAD_WAIT))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Remove from tracker' }))

    await waitFor(() => expect(fake.deletes).toEqual([ID]), LOAD_WAIT)
    await waitFor(() => expect(router.state.location.search).toBe(''), LOAD_WAIT)
  })

  it('treats a 404 as already removed', async () => {
    const user = userEvent.setup()
    const { fake } = openTracker()
    await screen.findByRole('button', { name: /^Change status of/ }, LOAD_WAIT)
    server.use(http.delete('*/api/applications/:id', () => notFoundEnvelope('Application not found')))
    fake.applications.clear() // removed in another tab
    await cardMenu(user)

    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Remove from tracker' }))

    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Removed from your tracker'), LOAD_WAIT)
    expect(toastError).not.toHaveBeenCalled()
  })

  it('keeps the record and says so when removing fails', async () => {
    const user = userEvent.setup()
    openTracker()
    server.use(http.delete('*/api/applications/:id', () => serverErrorEnvelope()))
    await cardMenu(user)

    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Remove from tracker' }))

    await waitFor(() => expect(toastError).toHaveBeenCalledWith("Couldn't remove this job from your tracker", expect.anything()), LOAD_WAIT)
    // The question stays open so it can be tried again or cancelled.
    await user.click(await screen.findByRole('button', { name: 'Cancel' }))
    expect(await screen.findByRole('link', { name: 'Backend Engineer' })).toBeInTheDocument()
  })

  it('reloads the tracker after removing', async () => {
    const user = userEvent.setup()
    const { queryClient } = openTracker()
    const spy = vi.spyOn(queryClient, 'invalidateQueries')
    await cardMenu(user)

    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Remove from tracker' }))

    await waitFor(() => expect(spy.mock.calls.map(([filters]) => filters?.queryKey)).toContainEqual(applicationKeys.all), LOAD_WAIT)
  })
})
