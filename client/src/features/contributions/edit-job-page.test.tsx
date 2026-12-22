import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeContributionsServer, makeOwnedJobs } from '@/test/contributions-handlers'
import { meSignedIn } from '@/test/auth-handlers'
import { makeJob } from '@/test/jobs-handlers'
import { server } from '@/test/msw-server'
import { renderApp } from '@/test/render'

const LOAD_WAIT = { timeout: 3000 }
const ID = '000000000000000000000001'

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

function open(path = `/contributions/${ID}/edit`, owned = makeOwnedJobs(3), others = [] as ReturnType<typeof makeJob>[]) {
  const fake = fakeContributionsServer(owned, others)
  server.use(meSignedIn(), ...fake.handlers)
  return { fake, ...renderApp(path) }
}

const title = () => screen.findByLabelText(/Job title/, {}, LOAD_WAIT)
const save = () => screen.getByRole('button', { name: 'Save changes' })
async function replace(user: ReturnType<typeof userEvent.setup>, label: RegExp | string, text: string) {
  const field = screen.getByLabelText(label)
  await user.clear(field)
  if (text) await user.type(field, text)
}

describe('Edit job page', () => {
  it('loads the whole job, description included, which the list leaves out', async () => {
    const { fake } = open()
    expect(await title()).toHaveValue('Job 1')
    expect(screen.getByLabelText('Description')).toHaveValue('Description of job 1')
    expect(fake.detailRequests).toEqual([ID])
    expect(screen.getByRole('heading', { level: 1, name: 'Edit job' })).toBeInTheDocument()
    expect(save()).toBeDisabled()
  })

  it('sends only the field that changed, says so, stays on the page, and goes back to waiting for a change', async () => {
    const user = userEvent.setup()
    const { fake, router } = open()
    await title()
    await replace(user, /Job title/, 'Staff Engineer')
    await user.click(save())

    await saidSuccess('Job updated')
    expect(fake.patches).toEqual([{ id: ID, body: { title: 'Staff Engineer' } }])
    expect(router.state.location.pathname).toBe(`/contributions/${ID}/edit`)
    await waitFor(() => expect(save()).toBeDisabled(), LOAD_WAIT)
    expect(screen.getByLabelText(/Job title/)).toHaveValue('Staff Engineer')
  })

  it('sends null for a field that was emptied', async () => {
    const user = userEvent.setup()
    const { fake } = open()
    await title()
    await replace(user, 'Place', '')
    await replace(user, 'Salary', '')
    await user.click(save())

    await saidSuccess('Job updated')
    expect(fake.patches[0]?.body).toEqual({ location: null, salary: null })
  })

  it('sends a new department on the edit page, and null when it is cleared', async () => {
    const user = userEvent.setup()
    const { fake } = open(`/contributions/${ID}/edit`, [{ ...makeOwnedJobs(1)[0]!, department: 'DESIGN' }])
    await title()
    const department = screen.getByLabelText('Department')
    expect(department).toHaveValue('DESIGN')

    await user.selectOptions(department, 'DATA_AI')
    await user.click(save())

    await saidSuccess('Job updated')
    expect(fake.patches[0]?.body).toEqual({ department: 'DATA_AI' })
  })

  it('clears the department to null on the edit page', async () => {
    const user = userEvent.setup()
    const { fake } = open(`/contributions/${ID}/edit`, [{ ...makeOwnedJobs(1)[0]!, department: 'DESIGN' }])
    await title()

    await user.selectOptions(screen.getByLabelText('Department'), '')
    await user.click(save())

    await saidSuccess('Job updated')
    expect(fake.patches[0]?.body).toEqual({ department: null })
  })

  it('sends the whole skills list when one is added, and a new closing date as YYYY-MM-DD', async () => {
    const user = userEvent.setup()
    const { fake } = open()
    await title()
    await user.type(screen.getByLabelText('Skills'), 'Redis{Enter}')
    await user.clear(screen.getByLabelText('Closing date'))
    await user.type(screen.getByLabelText('Closing date'), '2099-03-01')
    await user.click(save())

    await saidSuccess('Job updated')
    expect(fake.patches[0]?.body).toEqual({ skills: ['Node.js', 'MongoDB', 'Redis'], closingDate: '2099-03-01' })
  })

  it('edits and empties the HR contacts, sending the whole lists', async () => {
    const user = userEvent.setup()
    const job = makeOwnedJobs(1)[0]!
    const { fake } = open(`/contributions/${ID}/edit`, [
      { ...job, contactEmails: ['careers@acme.example'], contactPhones: ['+91 98765 43210'] },
    ])
    await title()
    await user.click(screen.getByRole('button', { name: 'Remove careers@acme.example' }))
    await user.type(screen.getByLabelText('HR emails'), 'hr@acme.example{Enter}')
    await user.click(screen.getByRole('button', { name: 'Remove +91 98765 43210' }))
    await user.click(save())

    await saidSuccess('Job updated')
    expect(fake.patches[0]?.body).toEqual({ contactEmails: ['hr@acme.example'], contactPhones: [] })
  })

  it('does not send the form when nothing changed, even by pressing Enter in a field', async () => {
    const user = userEvent.setup()
    const { fake } = open()
    await title()
    await user.type(screen.getByLabelText(/Job title/), '{Enter}')
    expect(fake.patches).toEqual([])
  })

  it('does not send a value the form refuses', async () => {
    const user = userEvent.setup()
    const { fake } = open()
    await title()
    await replace(user, /Original posting/, 'not a link')
    await user.click(save())

    expect(await screen.findByText(/starts with http:\/\/ or https:\/\//, { selector: 'p' })).toBeInTheDocument()
    expect(fake.patches).toEqual([])
  })

  it('shows the job as text, markup included', async () => {
    open(`/contributions/${ID}/edit`, [{ ...makeOwnedJobs(1)[0]!, title: '<img src=x onerror=alert(1)>', description: '<script>x</script>' }])
    expect(await title()).toHaveValue('<img src=x onerror=alert(1)>')
    expect(screen.getByLabelText('Description')).toHaveValue('<script>x</script>')
    expect(document.querySelector('main img, main script')).toBeNull()
  })

  describe('who can see the job', () => {
    it('asks before saving a change to private, and sends nothing when cancelled', async () => {
      const user = userEvent.setup()
      const { fake } = open()
      await title()
      await user.click(screen.getByRole('radio', { name: /Private/ }))
      await user.click(save())

      const dialog = await screen.findByRole('alertdialog', { name: 'Make “Job 1” private?' })
      expect(dialog).toHaveTextContent('This job is no longer shared with you')
      await user.click(screen.getByRole('button', { name: 'Cancel' }))
      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
      expect(fake.patches).toEqual([])
      expect(screen.getByRole('radio', { name: /Private/ })).toBeChecked()
    })

    it('saves the change to private together with the other edits once confirmed', async () => {
      const user = userEvent.setup()
      const { fake } = open()
      await title()
      await replace(user, 'Salary', '$200k')
      await user.click(screen.getByRole('radio', { name: /Private/ }))
      await user.click(save())
      await user.click(await screen.findByRole('button', { name: 'Make private' }))

      await saidSuccess('Job updated')
      expect(fake.patches).toEqual([{ id: ID, body: { salary: '$200k', visibility: 'PRIVATE' } }])
    })

    it('asks before saving a change to public', async () => {
      const user = userEvent.setup()
      const { fake } = open(`/contributions/${ID}/edit`, makeOwnedJobs(1, () => 'PRIVATE'))
      await title()
      await user.click(screen.getByRole('radio', { name: /Public/ }))
      await user.click(save())
      expect(await screen.findByRole('alertdialog', { name: 'Make “Job 1” public?' })).toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: 'Make public' }))

      await saidSuccess('Job updated')
      expect(fake.patches[0]?.body).toEqual({ visibility: 'PUBLIC' })
    })

    it('does not ask when visibility is untouched', async () => {
      const user = userEvent.setup()
      open()
      await title()
      await replace(user, 'Salary', '$1')
      await user.click(save())
      await saidSuccess('Job updated')
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    })
  })

  describe('when the save does not work', () => {
    it('shows the server’s message next to the field, keeps the text, and shows no toast', async () => {
      const user = userEvent.setup()
      open()
      server.use(
        http.patch('*/api/jobs/:id', () =>
          HttpResponse.json(
            { success: false, error: { code: 'VALIDATION_ERROR', message: 'Request validation failed', details: [{ path: 'title', message: 'The server did not like that title' }] } },
            { status: 400 },
          ),
        ),
      )
      await title()
      await replace(user, /Job title/, 'Something')
      await user.click(save())

      expect(await screen.findByText('The server did not like that title')).toBeInTheDocument()
      expect(screen.getByLabelText(/Job title/)).toHaveValue('Something')
      expect(screen.getByLabelText(/Job title/)).toBeInvalid()
      expect(toastError).not.toHaveBeenCalled()
    })

    it('says the save failed with the reason, and keeps the text so it can be tried again', async () => {
      const user = userEvent.setup()
      const { fake } = open()
      fake.refuse.add(ID)
      await title()
      await replace(user, /Job title/, 'Something')
      await user.click(save())

      await saidError("Couldn't save the job")
      expect(screen.getByLabelText(/Job title/)).toHaveValue('Something')
      expect(save()).toBeEnabled()
      expect(toastSuccess).not.toHaveBeenCalled()
    })

    it('says the job is gone when it was deleted meanwhile', async () => {
      const user = userEvent.setup()
      const { fake } = open()
      await title()
      fake.store.delete(ID)
      await replace(user, /Job title/, 'Something')
      await user.click(save())

      await waitFor(() => expect(toastError).toHaveBeenCalledWith('This job is no longer available'), LOAD_WAIT)
    })

    it('says "you cannot change this" when the server answers 403', async () => {
      const user = userEvent.setup()
      open()
      server.use(
        http.patch('*/api/jobs/:id', () =>
          HttpResponse.json({ success: false, error: { code: 'FORBIDDEN', message: 'You can only change your own jobs' } }, { status: 403 }),
        ),
      )
      await title()
      await replace(user, /Job title/, 'Something')
      await user.click(save())

      await waitFor(() => expect(toastError).toHaveBeenCalledWith("Couldn't save the job", { description: 'You can only change your own jobs' }), LOAD_WAIT)
    })
  })

  describe('jobs that cannot be edited', () => {
    it('gives no form for somebody else’s public job, and links to the job', async () => {
      const other = makeJob({ id: 'b'.repeat(24), title: 'Theirs', visibility: 'PUBLIC' })
      open(`/contributions/${'b'.repeat(24)}/edit`, makeOwnedJobs(1), [other])
      expect(await screen.findByRole('heading', { name: "You can't edit this job" }, LOAD_WAIT)).toBeInTheDocument()
      expect(screen.queryByLabelText(/Job title/)).not.toBeInTheDocument()
      expect(screen.getByRole('link', { name: 'View job' })).toHaveAttribute('href', `/jobs/${'b'.repeat(24)}`)
    })

    it('does not reveal that somebody else’s private job exists', async () => {
      const other = makeJob({ id: 'b'.repeat(24), visibility: 'PRIVATE' })
      open(`/contributions/${'b'.repeat(24)}/edit`, makeOwnedJobs(1), [other])
      expect(await screen.findByRole('heading', { name: "This job isn't available" }, LOAD_WAIT)).toBeInTheDocument()
      expect(screen.queryByText("You can't edit this job")).not.toBeInTheDocument()
    })

    it('does not ask the server about an id that is not 24 hex characters', async () => {
      const { fake } = open('/contributions/not-an-id/edit')
      expect(await screen.findByRole('heading', { name: "This job isn't available" }, LOAD_WAIT)).toBeInTheDocument()
      expect(fake.detailRequests).toEqual([])
    })

    it('shows an error with a retry when the job cannot be loaded', async () => {
      const user = userEvent.setup()
      const { fake } = open()
      let failing = true
      server.use(
        http.get('*/api/jobs/:id', ({ params }) => {
          if (failing) return HttpResponse.json({ success: false, error: { code: 'INTERNAL_SERVER_ERROR', message: 'Boom' } }, { status: 500 })
          fake.detailRequests.push(String(params.id))
          return HttpResponse.json({ success: true, data: { job: fake.store.get(ID) } })
        }),
      )
      expect(await screen.findByRole('alert', {}, { timeout: 8000 })).toHaveTextContent("Couldn't load this job")
      failing = false
      await user.click(screen.getByRole('button', { name: 'Try again' }))
      expect(await title()).toHaveValue('Job 1')
    }, 15000)
  })

  describe('leaving the page', () => {
    it('leaves at once when nothing was changed', async () => {
      const user = userEvent.setup()
      const { router } = open()
      await title()
      await user.click(screen.getByRole('link', { name: 'Back to My contributions' }))
      await waitFor(() => expect(router.state.location.pathname).toBe('/contributions'))
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    })

    it('asks first when there are unsaved changes, and "Keep editing" stays with the text intact', async () => {
      const user = userEvent.setup()
      const { router } = open()
      await title()
      await replace(user, /Job title/, 'Half done')
      await user.click(screen.getByRole('link', { name: 'Back to My contributions' }))

      const dialog = await screen.findByRole('alertdialog', { name: 'Discard your changes?' })
      expect(dialog).toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: 'Keep editing' }))
      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
      expect(router.state.location.pathname).toBe(`/contributions/${ID}/edit`)
      expect(screen.getByLabelText(/Job title/)).toHaveValue('Half done')
    })

    it('leaves when the changes are discarded', async () => {
      const user = userEvent.setup()
      const { router, fake } = open()
      await title()
      await replace(user, /Job title/, 'Half done')
      await user.click(screen.getByRole('link', { name: 'Back to My contributions' }))
      await user.click(await screen.findByRole('button', { name: 'Discard changes' }))

      await waitFor(() => expect(router.state.location.pathname).toBe('/contributions'))
      expect(fake.patches).toEqual([])
    })

    it('does not ask again after the changes were saved', async () => {
      const user = userEvent.setup()
      const { router } = open()
      await title()
      await replace(user, /Job title/, 'Done')
      await user.click(save())
      await saidSuccess('Job updated')
      await waitFor(() => expect(save()).toBeDisabled(), LOAD_WAIT)

      await user.click(screen.getByRole('link', { name: 'Back to My contributions' }))
      await waitFor(() => expect(router.state.location.pathname).toBe('/contributions'))
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    })

    it('warns the browser before the tab is closed while there are unsaved changes, and not otherwise', async () => {
      const user = userEvent.setup()
      open()
      await title()
      const clean = new Event('beforeunload', { cancelable: true })
      window.dispatchEvent(clean)
      expect(clean.defaultPrevented).toBe(false)

      await replace(user, /Job title/, 'Changed')
      await waitFor(() => {
        const dirty = new Event('beforeunload', { cancelable: true })
        window.dispatchEvent(dirty)
        expect(dirty.defaultPrevented).toBe(true)
      })
    })

    it('goes back to the list as it was left: filter, search and page', async () => {
      const user = userEvent.setup()
      const { router } = open('/contributions?visibility=public&q=job', makeOwnedJobs(3))
      const link = await screen.findByRole('link', { name: 'Edit Job 1' }, LOAD_WAIT)
      await user.click(link)
      await title()

      await user.click(screen.getByRole('link', { name: 'Back to My contributions' }))
      await waitFor(() => expect(router.state.location.pathname + router.state.location.search).toBe('/contributions?visibility=public&q=job'))
    })
  })

  describe('after a save', () => {
    it('updates the cached job page and reloads Explore, the tracker and the dashboard', async () => {
      const user = userEvent.setup()
      const { queryClient } = open()
      await title()
      queryClient.setQueryData(['jobs', 'explore', { q: '', page: 1 }], { jobs: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 0 } })
      queryClient.setQueryData(['applications', 'list', 'SAVED'], { pages: [], pageParams: [] })
      queryClient.setQueryData(['dashboard'], { counts: {} })
      await replace(user, /Job title/, 'Renamed')
      await user.click(save())

      await saidSuccess('Job updated')
      expect(queryClient.getQueryData<{ title: string }>(['jobs', 'detail', ID])?.title).toBe('Renamed')
      expect(queryClient.getQueryState(['jobs', 'explore', { q: '', page: 1 }])?.isInvalidated).toBe(true)
      expect(queryClient.getQueryState(['applications', 'list', 'SAVED'])?.isInvalidated).toBe(true)
      expect(queryClient.getQueryState(['dashboard'])?.isInvalidated).toBe(true)
    })

    it('shows the new title in the list when the person goes back', async () => {
      const user = userEvent.setup()
      open()
      await title()
      await replace(user, /Job title/, 'Renamed')
      await user.click(save())
      await saidSuccess('Job updated')
      await waitFor(() => expect(save()).toBeDisabled(), LOAD_WAIT)
      await user.click(screen.getByRole('link', { name: 'Back to My contributions' }))

      const list = await screen.findByRole('list', { name: 'Your jobs' }, LOAD_WAIT)
      await waitFor(() => expect(within(list).getByRole('link', { name: 'Renamed' })).toBeInTheDocument(), LOAD_WAIT)
    })
  })
})
