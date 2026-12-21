import type { QueryClient } from '@tanstack/react-query'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeContributionsServer, makeOwnedJobs } from '@/test/contributions-handlers'
import { meSignedIn } from '@/test/auth-handlers'
import { server } from '@/test/msw-server'
import { renderApp } from '@/test/render'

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
const saidSuccess = (text: string) => waitFor(() => expect(toastSuccess).toHaveBeenCalledWith(text), LOAD_WAIT)
const saidError = (title: string) => waitFor(() => expect(toastError).toHaveBeenCalledWith(title, expect.anything()), LOAD_WAIT)

function open(owned = makeOwnedJobs(3)) {
  const fake = fakeContributionsServer(owned)
  server.use(meSignedIn(), ...fake.handlers)
  return { fake, ...renderApp('/contributions') }
}

const list = () => screen.findByRole('list', { name: 'Your jobs' }, LOAD_WAIT)
const rowOf = async (title: string) => {
  const link = within(await list()).getByRole('link', { name: title })
  return within(link.closest('li') as HTMLElement)
}

/** The caches other pages keep: Explore, the tracker and the dashboard. A job change must mark all of them stale. */
function seedOtherCaches(queryClient: QueryClient) {
  queryClient.setQueryData(['jobs', 'explore', { q: '', page: 1 }], { jobs: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 0 } })
  queryClient.setQueryData(['applications', 'list', 'SAVED'], { pages: [], pageParams: [] })
  queryClient.setQueryData(['dashboard'], { counts: {} })
}
const isStale = (queryClient: QueryClient, key: readonly unknown[]) => queryClient.getQueryState(key)?.isInvalidated === true
function expectEverythingReloaded(queryClient: QueryClient) {
  expect(isStale(queryClient, ['jobs', 'explore', { q: '', page: 1 }])).toBe(true)
  expect(isStale(queryClient, ['applications', 'list', 'SAVED'])).toBe(true)
  expect(isStale(queryClient, ['dashboard'])).toBe(true)
}

describe('making a job private or public', () => {
  it('asks first, says what other people will see, and sends nothing when cancelled', async () => {
    const user = userEvent.setup()
    const { fake } = open()
    const row = await rowOf('Job 1')
    await user.click(row.getByRole('button', { name: 'Make private: Job 1' }))

    const dialog = await screen.findByRole('alertdialog', { name: 'Make “Job 1” private?' })
    expect(dialog).toHaveTextContent('This job is no longer shared with you')
    expect(dialog).toHaveTextContent('leaves Explore')
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus()

    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(fake.patches).toEqual([])
    expect(toastSuccess).not.toHaveBeenCalled()
  })

  it('sends only the visibility, then shows the job as private and offers to make it public', async () => {
    const user = userEvent.setup()
    const { fake } = open()
    const row = await rowOf('Job 1')
    await user.click(row.getByRole('button', { name: 'Make private: Job 1' }))
    await user.click(await screen.findByRole('button', { name: 'Make private' }))

    await saidSuccess('Made private')
    expect(fake.patches).toEqual([{ id: '000000000000000000000001', body: { visibility: 'PRIVATE' } }])
    await waitFor(async () => expect((await rowOf('Job 1')).getByRole('button', { name: 'Make public: Job 1' })).toBeInTheDocument(), LOAD_WAIT)
    expect((await rowOf('Job 1')).getByText('Private')).toBeInTheDocument()
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })

  it('asks before making a private job public, and says everyone signed in can find it', async () => {
    const user = userEvent.setup()
    const { fake } = open(makeOwnedJobs(2, () => 'PRIVATE'))
    const row = await rowOf('Job 2')
    await user.click(row.getByRole('button', { name: 'Make public: Job 2' }))

    const dialog = await screen.findByRole('alertdialog', { name: 'Make “Job 2” public?' })
    expect(dialog).toHaveTextContent('Everyone who is signed in can find it in Explore')
    await user.click(screen.getByRole('button', { name: 'Make public' }))

    await saidSuccess('Made public')
    expect(fake.patches).toEqual([{ id: '000000000000000000000002', body: { visibility: 'PUBLIC' } }])
  })

  it('is not optimistic: the job stays as it was, and the button waits, until the server has answered', async () => {
    const user = userEvent.setup()
    const { fake } = open()
    let release: () => void = () => undefined
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    fake.hooks.beforePatch = () => gate
    const row = await rowOf('Job 1')
    await user.click(row.getByRole('button', { name: 'Make private: Job 1' }))
    await user.click(await screen.findByRole('button', { name: 'Make private' }))

    await waitFor(() => expect(fake.patches).toHaveLength(1))
    expect(row.getByText('Public')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Make private' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()

    release()
    await saidSuccess('Made private')
  })

  it('keeps the question open and says why when the server refuses', async () => {
    const user = userEvent.setup()
    const { fake } = open()
    fake.refuse.add('000000000000000000000001')
    const row = await rowOf('Job 1')
    await user.click(row.getByRole('button', { name: 'Make private: Job 1' }))
    await user.click(await screen.findByRole('button', { name: 'Make private' }))

    await saidError("Couldn't change who can see this job")
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
    expect(row.getByText('Public')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Make private' })).toBeEnabled()
    expect(toastSuccess).not.toHaveBeenCalled()
  })

  it('says the job is gone when the server answers 404', async () => {
    const user = userEvent.setup()
    const { fake } = open()
    const row = await rowOf('Job 1')
    fake.store.delete('000000000000000000000001')
    await user.click(row.getByRole('button', { name: 'Make private: Job 1' }))
    await user.click(await screen.findByRole('button', { name: 'Make private' }))

    await waitFor(() => expect(toastError).toHaveBeenCalledWith('This job is no longer available'), LOAD_WAIT)
  })

  it('reloads Explore, the tracker and the dashboard after a change', async () => {
    const user = userEvent.setup()
    const { queryClient } = open()
    const row = await rowOf('Job 1')
    seedOtherCaches(queryClient)
    await user.click(row.getByRole('button', { name: 'Make private: Job 1' }))
    await user.click(await screen.findByRole('button', { name: 'Make private' }))

    await saidSuccess('Made private')
    expectEverythingReloaded(queryClient)
  })

  it('reloads them after a failed change too, so the screen never keeps a guess', async () => {
    const user = userEvent.setup()
    const { queryClient, fake } = open()
    fake.refuse.add('000000000000000000000001')
    const row = await rowOf('Job 1')
    seedOtherCaches(queryClient)
    await user.click(row.getByRole('button', { name: 'Make private: Job 1' }))
    await user.click(await screen.findByRole('button', { name: 'Make private' }))

    await saidError("Couldn't change who can see this job")
    expectEverythingReloaded(queryClient)
  })
})

describe('deleting a job', () => {
  async function openDeleteDialog(user: ReturnType<typeof userEvent.setup>, title = 'Job 1') {
    const row = await rowOf(title)
    await user.click(row.getByRole('button', { name: `More actions for ${title}` }))
    await user.click(await screen.findByRole('menuitem', { name: 'Delete…' }))
    return screen.findByRole('alertdialog', { name: `Delete “${title}”?` })
  }

  it('starts with nothing chosen and the confirm button off', async () => {
    const user = userEvent.setup()
    open()
    const dialog = await openDeleteDialog(user)

    for (const radio of within(dialog).getAllByRole('radio')) expect(radio).not.toBeChecked()
    expect(within(dialog).getByRole('button', { name: 'Choose an option' })).toBeDisabled()
    expect(within(dialog).queryByText(/If anyone tracks this job/)).not.toBeInTheDocument()
  })

  it('shows, for each choice, exactly what people who track the job will see', async () => {
    const user = userEvent.setup()
    open()
    const dialog = await openDeleteDialog(user)

    await user.click(within(dialog).getByRole('radio', { name: /Make private instead/ }))
    expect(dialog).toHaveTextContent('If anyone tracks this job, they will see:')
    expect(dialog).toHaveTextContent('This job is no longer shared with you')
    expect(within(dialog).getByRole('button', { name: 'Make private' })).toBeEnabled()

    await user.click(within(dialog).getByRole('radio', { name: /Remove it/ }))
    expect(dialog).toHaveTextContent('Removed by the poster')
    expect(dialog).not.toHaveTextContent('no longer shared with you')

    await user.click(within(dialog).getByRole('radio', { name: /fake or misleading/ }))
    expect(dialog).toHaveTextContent('The poster marked this posting as fake or misleading')
    expect(within(dialog).getByRole('button', { name: 'Mark as fake or misleading' })).toBeEnabled()
  })

  it('"Make private" changes the visibility and deletes nothing', async () => {
    const user = userEvent.setup()
    const { fake } = open()
    const dialog = await openDeleteDialog(user)
    await user.click(within(dialog).getByRole('radio', { name: /Make private instead/ }))
    await user.click(within(dialog).getByRole('button', { name: 'Make private' }))

    await saidSuccess('Made private')
    expect(fake.patches).toEqual([{ id: '000000000000000000000001', body: { visibility: 'PRIVATE' } }])
    expect(fake.deletes).toEqual([])
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect((await rowOf('Job 1')).getByText('Private')).toBeInTheDocument()
  })

  it('"Remove it" deletes with the reason REMOVED_BY_CREATOR and the job leaves the list', async () => {
    const user = userEvent.setup()
    const { fake } = open()
    const dialog = await openDeleteDialog(user)
    await user.click(within(dialog).getByRole('radio', { name: /Remove it/ }))
    await user.click(within(dialog).getByRole('button', { name: 'Remove job' }))

    await saidSuccess('Job removed')
    expect(fake.deletes).toEqual([{ id: '000000000000000000000001', reason: 'REMOVED_BY_CREATOR' }])
    expect(fake.patches).toEqual([])
    await waitFor(async () => expect(within(await list()).queryByRole('link', { name: 'Job 1' })).not.toBeInTheDocument(), LOAD_WAIT)
    expect(fake.removed.get('000000000000000000000001')).toBe('REMOVED_BY_CREATOR')
  })

  it('"fake or misleading" deletes with the reason FAKE_OR_MISLEADING', async () => {
    const user = userEvent.setup()
    const { fake } = open()
    const dialog = await openDeleteDialog(user, 'Job 2')
    await user.click(within(dialog).getByRole('radio', { name: /fake or misleading/ }))
    await user.click(within(dialog).getByRole('button', { name: 'Mark as fake or misleading' }))

    await saidSuccess('Marked as fake or misleading')
    expect(fake.deletes).toEqual([{ id: '000000000000000000000002', reason: 'FAKE_OR_MISLEADING' }])
  })

  it('does not offer "make private" for a job that is already private', async () => {
    const user = userEvent.setup()
    open(makeOwnedJobs(2, () => 'PRIVATE'))
    const dialog = await openDeleteDialog(user)

    expect(within(dialog).queryByRole('radio', { name: /Make private instead/ })).not.toBeInTheDocument()
    expect(within(dialog).getAllByRole('radio')).toHaveLength(2)
  })

  it('does nothing on Escape or Cancel, and starts again with nothing chosen when reopened', async () => {
    const user = userEvent.setup()
    const { fake } = open()
    const dialog = await openDeleteDialog(user)
    await user.click(within(dialog).getByRole('radio', { name: /Remove it/ }))
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(fake.deletes).toEqual([])
    expect(fake.patches).toEqual([])

    const again = await openDeleteDialog(user)
    for (const radio of within(again).getAllByRole('radio')) expect(radio).not.toBeChecked()
  })

  it('keeps the question and the choice open, and says why, when the server refuses', async () => {
    const user = userEvent.setup()
    const { fake } = open()
    fake.refuse.add('000000000000000000000001')
    const dialog = await openDeleteDialog(user)
    await user.click(within(dialog).getByRole('radio', { name: /Remove it/ }))
    await user.click(within(dialog).getByRole('button', { name: 'Remove job' }))

    await saidError("Couldn't delete the job")
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
    expect(within(dialog).getByRole('radio', { name: /Remove it/ })).toBeChecked()
    expect(within(dialog).getByRole('button', { name: 'Remove job' })).toBeEnabled()
    expect(toastSuccess).not.toHaveBeenCalled()
  })

  it('counts a 404 as removed: the job is already gone, which is what was asked', async () => {
    const user = userEvent.setup()
    const { fake } = open()
    const dialog = await openDeleteDialog(user)
    fake.store.delete('000000000000000000000001')
    await user.click(within(dialog).getByRole('radio', { name: /Remove it/ }))
    await user.click(within(dialog).getByRole('button', { name: 'Remove job' }))

    await saidSuccess('Job removed')
    expect(toastError).not.toHaveBeenCalled()
  })

  it('reloads Explore, the tracker and the dashboard after a deletion', async () => {
    const user = userEvent.setup()
    const { queryClient } = open()
    const dialog = await openDeleteDialog(user)
    seedOtherCaches(queryClient)
    await user.click(within(dialog).getByRole('radio', { name: /Remove it/ }))
    await user.click(within(dialog).getByRole('button', { name: 'Remove job' }))

    await saidSuccess('Job removed')
    expectEverythingReloaded(queryClient)
  })

  it('returns focus to the "more actions" button when the dialog is cancelled', async () => {
    const user = userEvent.setup()
    open()
    await openDeleteDialog(user)
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(screen.getByRole('button', { name: 'More actions for Job 1' })).toHaveFocus()
  })
})
