import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { meSignedIn } from '@/test/auth-handlers'
import { fakeJobsServer, makeJob, notFoundEnvelope, serverErrorEnvelope } from '@/test/jobs-handlers'
import { server } from '@/test/msw-server'
import { renderApp } from '@/test/render'
import { appId, track } from '@/test/tracker-fixtures'
import { titlesIn } from '@/test/tracker-table-helpers'
import type { ApplicationStatus } from '@/types/application-status'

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

/** One job in the tracker, with the sheet already addressed in the URL. */
function openSheet(options: { status?: ApplicationStatus; notes?: string | null; appliedAt?: string | null; path?: string } = {}) {
  const job = makeJob({ title: 'Backend Engineer', company: 'Acme', description: 'Build APIs' })
  const fake = fakeJobsServer([job])
  track(fake, job, options.status ?? 'SAVED', { id: ID, notes: options.notes ?? null, appliedAt: options.appliedAt ?? null })
  server.use(meSignedIn(), ...fake.handlers)
  const view = renderApp(options.path ?? `/tracker?application=${ID}`)
  return { fake, job, ...view }
}

const sheet = () => screen.findByRole('dialog', {}, LOAD_WAIT)
const notesBox = async () => within(await sheet()).findByLabelText('Notes', {}, LOAD_WAIT)
const dateBox = async () => within(await sheet()).findByLabelText('Date applied', {}, LOAD_WAIT)
const saveButton = async () => within(await sheet()).getByRole('button', { name: 'Save changes' })

describe('the record sheet', () => {
  it('opens from the address, with the job, its notes and its date', async () => {
    openSheet({ notes: 'Sent CV to Sam', status: 'APPLIED', appliedAt: '2026-12-03T00:00:00.000Z' })

    const dialog = await sheet()
    expect(await within(dialog).findByText('Acme', {}, LOAD_WAIT)).toBeInTheDocument()
    expect(within(dialog).getByRole('heading', { name: 'Backend Engineer' })).toBeInTheDocument()
    expect(await notesBox()).toHaveValue('Sent CV to Sam')
    expect(await dateBox()).toHaveValue('2026-12-03')
    expect(within(dialog).getByRole('link', { name: 'View job' })).toHaveAttribute('href', expect.stringMatching(/^\/jobs\//))
    expect(within(dialog).getByRole('link', { name: /Original posting/ })).toBeInTheDocument()
  })

  it('opens when a row title is clicked, and closes back to the list', async () => {
    const user = userEvent.setup()
    const { router } = openSheet({ path: '/tracker' })

    await user.click(await screen.findByRole('link', { name: 'Backend Engineer' }, LOAD_WAIT))
    expect(router.state.location.search).toBe(`?application=${ID}`)
    await sheet()

    await user.click(within(await sheet()).getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(router.state.location.search).toBe(''), LOAD_WAIT)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('says so when the record is gone, without any error alert', async () => {
    openSheet()
    server.use(http.get('*/api/applications/:id', () => notFoundEnvelope('Application not found')))

    expect(await screen.findByText('This job is no longer in your tracker', {}, LOAD_WAIT)).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('does not ask the server about an id that cannot be real', async () => {
    // No handler matches a request for this id: one would fail the test (onUnhandledFrame: 'error').
    openSheet({ path: '/tracker?application=nope' })

    expect(await screen.findByText('This job is no longer in your tracker', {}, LOAD_WAIT)).toBeInTheDocument()
  })
})

describe('the record sheet for a job the poster hid or removed', () => {
  it.each([
    ['HIDDEN_BY_POSTER', null, 'This job is no longer shared with you'],
    ['REMOVED', 'REMOVED_BY_CREATOR', 'Removed by the poster'],
    ['REMOVED', 'FAKE_OR_MISLEADING', 'The poster marked this posting as fake or misleading'],
  ] as const)('shows %s (%s) as "%s" with no job content, and keeps the notes editable', async (state, reason, title) => {
    const job = makeJob({ title: 'Secret Title', company: 'Secret Co' })
    const fake = fakeJobsServer([job])
    track(fake, job, 'INTERVIEW', { id: ID, notes: 'My own note' })
    fake.unavailable.set(job.id, { state, reason })
    server.use(meSignedIn(), ...fake.handlers)
    renderApp(`/tracker?application=${ID}`)

    const dialog = await sheet()
    expect((await within(dialog).findAllByText(title, {}, LOAD_WAIT)).length).toBeGreaterThan(0)
    expect(await notesBox()).toHaveValue('My own note')
    expect(within(dialog).queryByText(/Secret/)).not.toBeInTheDocument()
    expect(within(dialog).queryByRole('link', { name: 'View job' })).not.toBeInTheDocument()
  })
})

describe('editing notes and the applied date', () => {
  it('sends only the notes when only the notes changed, and keeps them in the sheet', async () => {
    const user = userEvent.setup()
    const { fake } = openSheet({ notes: 'Old' })
    const notes = await notesBox()
    await waitFor(() => expect(notes).toHaveValue('Old'))

    await user.clear(notes)
    await user.type(notes, 'New note')
    await user.click(await saveButton())

    await waitFor(() => expect(fake.patches).toHaveLength(1), LOAD_WAIT)
    expect(fake.patches[0]).toEqual({ id: ID, body: { notes: 'New note' } })
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Changes saved'), LOAD_WAIT)
    expect(await notesBox()).toHaveValue('New note')
    expect(await saveButton()).toBeDisabled()
  })

  it('sends the date as YYYY-MM-DD, and null when it is cleared', async () => {
    const user = userEvent.setup()
    const { fake } = openSheet()
    fireEvent.change(await dateBox(), { target: { value: '2026-12-20' } })
    await user.click(await saveButton())
    await waitFor(() => expect(fake.patches).toHaveLength(1), LOAD_WAIT)
    expect(fake.patches[0]?.body).toEqual({ appliedAt: '2026-12-20' })

    await user.click(within(await sheet()).getByRole('button', { name: 'Clear date' }))
    expect(await dateBox()).toHaveValue('')
    await user.click(await saveButton())

    await waitFor(() => expect(fake.patches).toHaveLength(2), LOAD_WAIT)
    expect(fake.patches[1]?.body).toEqual({ appliedAt: null })
  })

  it('clears the notes with null', async () => {
    const user = userEvent.setup()
    const { fake } = openSheet({ notes: 'Something' })
    const notes = await notesBox()
    await waitFor(() => expect(notes).toHaveValue('Something'))

    await user.clear(notes)
    await user.click(await saveButton())

    await waitFor(() => expect(fake.patches).toHaveLength(1), LOAD_WAIT)
    expect(fake.patches[0]?.body).toEqual({ notes: null })
  })

  it('allows exactly 5000 characters and stops at 5001 without asking the server', async () => {
    const user = userEvent.setup()
    const { fake } = openSheet()
    const notes = await notesBox()

    fireEvent.change(notes, { target: { value: 'a'.repeat(5001) } })
    expect(await within(await sheet()).findByText('5001 / 5000')).toBeInTheDocument()
    await user.click(await saveButton())

    expect(await within(await sheet()).findByText('Notes can be at most 5000 characters.')).toBeInTheDocument()
    expect(notes).toHaveAttribute('aria-invalid', 'true')
    expect(fake.patches).toEqual([])

    fireEvent.change(notes, { target: { value: 'a'.repeat(5000) } })
    await user.click(await saveButton())
    await waitFor(() => expect(fake.patches).toHaveLength(1), LOAD_WAIT)
  })

  it('shows a refusal from the server next to the field, without a toast', async () => {
    const user = userEvent.setup()
    openSheet()
    server.use(
      http.patch('*/api/applications/:id', () =>
        HttpResponse.json(
          { success: false, error: { code: 'VALIDATION_ERROR', message: 'Request validation failed', details: [{ path: 'notes', message: 'Notes were refused' }] } },
          { status: 400 },
        ),
      ),
    )
    await user.type(await notesBox(), 'x')
    await user.click(await saveButton())

    expect(await within(await sheet()).findByText('Notes were refused', {}, LOAD_WAIT)).toBeInTheDocument()
    expect(toastError).not.toHaveBeenCalled()
  })

  it('keeps what was typed and says so when saving fails for another reason', async () => {
    const user = userEvent.setup()
    openSheet()
    server.use(http.patch('*/api/applications/:id', () => serverErrorEnvelope()))
    const notes = await notesBox()
    await user.type(notes, 'keep me')
    await user.click(await saveButton())

    await waitFor(() => expect(toastError).toHaveBeenCalledWith("Couldn't save your changes", expect.anything()), LOAD_WAIT)
    expect(notes).toHaveValue('keep me')
    expect(await saveButton()).toBeEnabled()
  })

  it('changes the status from the sheet and fills in the date the server stamps on Applied', async () => {
    const user = userEvent.setup()
    const { fake } = openSheet()
    const dialog = await sheet()

    await user.click(await within(dialog).findByRole('button', { name: /^Status: Saved/ }, LOAD_WAIT))
    await user.click(await screen.findByRole('menuitemradio', { name: 'Applied' }))

    await waitFor(() => expect(fake.patches[0]?.body).toEqual({ status: 'APPLIED' }), LOAD_WAIT)
    await waitFor(async () => expect(await dateBox()).toHaveValue('2026-12-16'), LOAD_WAIT)
    await waitFor(() => expect(titlesIn('Applied')).toEqual(['Backend Engineer']), LOAD_WAIT)
  })
})

describe('closing with unsaved edits', () => {
  it('asks first, keeps the edits on "Keep editing" and closes on "Discard changes"', async () => {
    const user = userEvent.setup()
    const { router } = openSheet()
    const notes = await notesBox()
    await user.type(notes, 'draft')

    await user.click(within(await sheet()).getByRole('button', { name: 'Close' }))
    const question = await screen.findByRole('alertdialog')
    expect(within(question).getByText('Discard your changes?')).toBeInTheDocument()
    await user.click(within(question).getByRole('button', { name: 'Keep editing' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(notes).toHaveValue('draft')

    await user.click(within(await sheet()).getByRole('button', { name: 'Close' }))
    await user.click(await screen.findByRole('button', { name: 'Discard changes' }))
    await waitFor(() => expect(router.state.location.search).toBe(''), LOAD_WAIT)
  })

  it('closes at once when nothing was changed', async () => {
    const user = userEvent.setup()
    const { router } = openSheet()
    await notesBox()

    await user.click(within(await sheet()).getByRole('button', { name: 'Close' }))

    await waitFor(() => expect(router.state.location.search).toBe(''), LOAD_WAIT)
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })
})
