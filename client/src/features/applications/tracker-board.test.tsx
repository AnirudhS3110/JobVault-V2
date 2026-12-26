import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { meSignedIn } from '@/test/auth-handlers'
import { fakeJobsServer, makeJob, makeJobs } from '@/test/jobs-handlers'
import { server } from '@/test/msw-server'
import { renderApp } from '@/test/render'
import { appId, track } from '@/test/tracker-fixtures'
import { allTitles, rowOf, titlesIn } from '@/test/tracker-table-helpers'
import { APPLICATION_STATUSES } from '@/types/application-status'

const LOAD_WAIT = { timeout: 3000 }
// A failed load is retried twice with a growing pause before the error shows.
const ERROR_WAIT = { timeout: 8000 }

let toastSuccess: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  toastSuccess = vi.spyOn(toast, 'success')
})
afterEach(() => {
  vi.restoreAllMocks()
})

function openTracker(setup: (fake: ReturnType<typeof fakeJobsServer>) => void = () => undefined, jobs = makeJobs(4), path = '/tracker') {
  const fake = fakeJobsServer(jobs)
  setup(fake)
  server.use(meSignedIn(), ...fake.handlers)
  return { fake, jobs, ...renderApp(path) }
}

/** Job 1 and Job 2 Saved (Job 2 changed last), Job 3 Interview, Job 4 Rejected. */
const fourJobs = (fake: ReturnType<typeof fakeJobsServer>) => {
  const [a, b, c, d] = makeJobs(4)
  track(fake, a!, 'SAVED', { statusUpdatedAt: '2026-12-10T10:00:00.000Z' })
  track(fake, b!, 'SAVED', { statusUpdatedAt: '2026-12-12T10:00:00.000Z' })
  track(fake, c!, 'INTERVIEW', { statusUpdatedAt: '2026-12-11T10:00:00.000Z' })
  track(fake, d!, 'REJECTED', { statusUpdatedAt: '2026-12-09T10:00:00.000Z' })
}

const loaded = () => waitFor(() => expect(allTitles()).toHaveLength(4), LOAD_WAIT)
const stage = (name: string) => screen.getByRole('button', { name })

async function openManageMenu(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: /Manage selected/ }))
}

describe('tracker table', () => {
  it('shows one row per job, the latest status change first, whatever the status', async () => {
    openTracker(fourJobs)

    await loaded()
    expect(allTitles()).toEqual(['Job 2', 'Job 3', 'Job 1', 'Job 4'])
    expect(titlesIn('Saved')).toEqual(['Job 2', 'Job 1'])
    expect(titlesIn('Interview')).toEqual(['Job 3'])
    expect(titlesIn('Rejected')).toEqual(['Job 4'])
    expect(titlesIn('Applied')).toEqual([])
  })

  it('asks the server for one status at a time, 100 per page', async () => {
    const { fake } = openTracker((fake) => track(fake, makeJob(), 'APPLIED'), [makeJob()])

    await waitFor(() => expect(fake.applicationRequests).toHaveLength(7), LOAD_WAIT)
    const params = fake.applicationRequests.map((url) => [url.searchParams.get('status'), url.searchParams.get('page'), url.searchParams.get('limit')])
    expect(params.map(([status]) => status).sort()).toEqual([...APPLICATION_STATUSES].sort())
    expect(params.every(([, page, limit]) => page === '1' && limit === '100')).toBe(true)
  })

  it('shows the job, the company, the salary, the location, the status and the dates in a row', async () => {
    const job = makeJob({ title: 'Backend Engineer', company: 'Acme', salary: '$120k', location: 'Berlin', closingDate: '2026-12-31T00:00:00.000Z' })
    openTracker((fake) => {
      track(fake, job, 'APPLIED', { savedAt: '2026-12-01T10:00:00.000Z', appliedAt: '2026-12-03T00:00:00.000Z' })
    }, [job])

    await waitFor(() => expect(allTitles()).toEqual(['Backend Engineer']), LOAD_WAIT)
    const row = within(rowOf('Backend Engineer'))
    expect(row.getByRole('link', { name: 'Backend Engineer' })).toHaveAttribute('href', expect.stringContaining('?application='))
    for (const text of ['Acme', '$120k', 'Berlin', 'Applied', '1 Dec 2026', '31 Dec 2026', '3 Dec 2026']) {
      expect(row.getByText(text)).toBeInTheDocument()
    }
  })

  it('shows text from people as text, never as markup', async () => {
    const job = makeJob({ title: '<img src=x onerror=alert(1)>Dev', company: '<b>Evil</b>' })
    openTracker((fake) => {
      track(fake, job, 'SAVED', { notes: '<script>alert(1)</script>' })
    }, [job])

    await waitFor(() => expect(allTitles()).toEqual(['<img src=x onerror=alert(1)>Dev']), LOAD_WAIT)
    expect(screen.getByText('<b>Evil</b>')).toBeInTheDocument()
    expect(document.querySelector('table img, table b, table script')).toBeNull()
  })

  it("says what the poster did to a job instead of showing it", async () => {
    const jobs = makeJobs(3)
    openTracker((fake) => {
      track(fake, jobs[0]!, 'APPLIED')
      track(fake, jobs[1]!, 'APPLIED')
      track(fake, jobs[2]!, 'APPLIED')
      fake.unavailable.set(jobs[0]!.id, { state: 'HIDDEN_BY_POSTER', reason: null })
      fake.unavailable.set(jobs[1]!.id, { state: 'REMOVED', reason: 'FAKE_OR_MISLEADING' })
      fake.unavailable.set(jobs[2]!.id, { state: 'REMOVED', reason: 'REMOVED_BY_CREATOR' })
    }, jobs)

    await waitFor(() => expect(screen.queryAllByRole('rowheader')).toHaveLength(3), LOAD_WAIT)
    expect(screen.getByText('This job is no longer shared with you')).toBeInTheDocument()
    expect(screen.getByText('The poster marked this posting as fake or misleading')).toBeInTheDocument()
    expect(screen.getByText('Removed by the poster')).toBeInTheDocument()
    // Nothing about the job itself: not its title, not its company.
    expect(screen.queryByText(/Job \d/)).not.toBeInTheDocument()
    expect(screen.queryByText(/Company \d/)).not.toBeInTheDocument()
  })

  it('shows the empty state with a way to Explore when every status is empty', async () => {
    openTracker(undefined, [makeJob()])

    expect(await screen.findByRole('heading', { name: 'Nothing in your tracker yet' }, LOAD_WAIT)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Explore jobs' })).toHaveAttribute('href', '/explore')
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
  })
})

describe('the stage bar', () => {
  it('counts each status, and a dash is a status with none', async () => {
    openTracker(fourJobs)

    await loaded()
    expect(stage('Saved: 2 jobs')).toHaveTextContent('2')
    expect(stage('Interview: 1 job')).toHaveTextContent('1')
    expect(stage('Applied: 0 jobs')).toHaveTextContent('–')
  })

  it('narrows the table to a status, and shows everything again when it is pressed a second time', async () => {
    const user = userEvent.setup()
    openTracker(fourJobs)
    await loaded()

    await user.click(stage('Saved: 2 jobs'))
    expect(allTitles()).toEqual(['Job 2', 'Job 1'])
    expect(stage('Saved: 2 jobs')).toHaveAttribute('aria-pressed', 'true')

    await user.click(stage('Interview: 1 job'))
    expect(allTitles()).toEqual(['Job 3'])

    await user.click(stage('Interview: 1 job'))
    expect(allTitles()).toEqual(['Job 2', 'Job 3', 'Job 1', 'Job 4'])
    expect(stage('Interview: 1 job')).toHaveAttribute('aria-pressed', 'false')
  })
})

describe('search and sorting', () => {
  it('searches the title, the company and the location', async () => {
    const user = userEvent.setup()
    openTracker(fourJobs)
    await loaded()

    await user.type(screen.getByRole('searchbox', { name: 'Search your jobs' }), 'company 3')

    expect(allTitles()).toEqual(['Job 3'])
  })

  it('says nothing matches, and clears the search and the status filter on request', async () => {
    const user = userEvent.setup()
    openTracker(fourJobs)
    await loaded()
    await user.click(stage('Saved: 2 jobs'))

    await user.type(screen.getByRole('searchbox', { name: 'Search your jobs' }), 'zzz')
    expect(screen.getByRole('heading', { name: 'No jobs match' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(allTitles()).toHaveLength(4)
    expect(screen.getByRole('searchbox', { name: 'Search your jobs' })).toHaveValue('')
  })

  it('sorts by a column up, then down, then back to the default order', async () => {
    const user = userEvent.setup()
    openTracker(fourJobs)
    await loaded()

    await user.click(screen.getByRole('button', { name: 'Job position' }))
    expect(allTitles()).toEqual(['Job 1', 'Job 2', 'Job 3', 'Job 4'])
    expect(screen.getByRole('columnheader', { name: 'Job position' })).toHaveAttribute('aria-sort', 'ascending')

    await user.click(screen.getByRole('button', { name: 'Job position' }))
    expect(allTitles()).toEqual(['Job 4', 'Job 3', 'Job 2', 'Job 1'])
    expect(screen.getByRole('columnheader', { name: 'Job position' })).toHaveAttribute('aria-sort', 'descending')

    await user.click(screen.getByRole('button', { name: 'Job position' }))
    expect(allTitles()).toEqual(['Job 2', 'Job 3', 'Job 1', 'Job 4'])
  })
})

describe('the website filter', () => {
  it('narrows loaded rows with counts from status and search, clears with Clear filters, and keeps selection working', async () => {
    const user = userEvent.setup()
    const jobs = [
      makeJob({ id: 'a'.repeat(24), title: 'LinkedIn One', site: 'LINKEDIN' }),
      makeJob({ id: 'b'.repeat(24), title: 'LinkedIn Two', site: 'LINKEDIN' }),
      makeJob({ id: 'c'.repeat(24), title: 'Naukri One', site: 'NAUKRI' }),
      makeJob({ id: 'd'.repeat(24), title: 'Other One', site: 'OTHER' }),
    ]
    openTracker((fake) => {
      track(fake, jobs[0]!, 'SAVED', { statusUpdatedAt: '2026-12-10T10:00:00.000Z' })
      track(fake, jobs[1]!, 'APPLIED', { statusUpdatedAt: '2026-12-11T10:00:00.000Z' })
      track(fake, jobs[2]!, 'SAVED', { statusUpdatedAt: '2026-12-12T10:00:00.000Z' })
      track(fake, jobs[3]!, 'APPLIED', { statusUpdatedAt: '2026-12-13T10:00:00.000Z' })
    }, jobs)
    await loaded()

    const group = () => screen.getByRole('group', { name: 'Website' })
    expect(within(group()).getByRole('button', { name: 'LinkedIn (2)' })).toBeInTheDocument()
    expect(within(group()).getByRole('button', { name: 'Naukri (1)' })).toBeInTheDocument()
    expect(within(group()).getByRole('button', { name: 'Others (1)' })).toBeInTheDocument()

    await user.click(stage('Saved: 2 jobs'))
    expect(within(group()).getByRole('button', { name: 'LinkedIn (1)' })).toBeInTheDocument()
    expect(within(group()).getByRole('button', { name: 'Naukri (1)' })).toBeInTheDocument()
    expect(within(group()).queryByRole('button', { name: /Others/ })).not.toBeInTheDocument()

    await user.click(within(group()).getByRole('button', { name: 'LinkedIn (1)' }))
    expect(allTitles()).toEqual(['LinkedIn One'])

    await user.type(screen.getByRole('searchbox', { name: 'Search your jobs' }), 'Naukri')
    expect(screen.getByRole('heading', { name: 'No jobs match' })).toBeInTheDocument()
    expect(within(group()).getByRole('button', { name: 'LinkedIn (0)' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(group()).getByRole('button', { name: 'Naukri (1)' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(allTitles()).toHaveLength(4)
    expect(within(group()).getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true')

    await user.click(screen.getByRole('checkbox', { name: 'Select LinkedIn One' }))
    expect(screen.getByRole('button', { name: /Manage selected/ })).toBeInTheDocument()
    await user.click(within(group()).getByRole('button', { name: 'Naukri (1)' }))
    expect(screen.queryByRole('checkbox', { name: 'Select LinkedIn One' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Manage selected/ })).not.toBeInTheDocument()
    expect(allTitles()).toEqual(['Naukri One'])
  })

  it('counts a row whose job is no longer available as Others', async () => {
    const user = userEvent.setup()
    const jobs = [
      makeJob({ id: 'a'.repeat(24), title: 'Gone', site: 'LINKEDIN' }),
      makeJob({ id: 'b'.repeat(24), title: 'Here', site: 'LINKEDIN' }),
    ]
    openTracker((fake) => {
      track(fake, jobs[0]!, 'SAVED')
      track(fake, jobs[1]!, 'SAVED')
      fake.unavailable.set(jobs[0]!.id, { state: 'HIDDEN_BY_POSTER', reason: null })
    }, jobs)
    await waitFor(() => expect(within(screen.getByRole('group', { name: 'Website' })).getByRole('button', { name: 'Others (1)' })).toBeInTheDocument(), LOAD_WAIT)

    const group = screen.getByRole('group', { name: 'Website' })
    expect(within(group).getByRole('button', { name: 'LinkedIn (1)' })).toBeInTheDocument()
    await user.click(within(group).getByRole('button', { name: 'Others (1)' }))
    expect(screen.getByText('This job is no longer shared with you')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Here' })).not.toBeInTheDocument()
  })
})

describe('loading', () => {
  it('keeps the other statuses when one fails, and retries only that one', async () => {
    const user = userEvent.setup()
    let failing = true
    openTracker((fake) => {
      track(fake, makeJob(), 'SAVED')
    }, [makeJob()])
    server.use(
      http.get('*/api/applications', ({ request }) => {
        if (failing && new URL(request.url).searchParams.get('status') === 'OFFER') {
          return HttpResponse.json({ success: false, error: { code: 'INTERNAL_SERVER_ERROR', message: 'Something went wrong' } }, { status: 500 })
        }
        return undefined
      }),
    )

    const alert = await screen.findByRole('alert', {}, ERROR_WAIT)
    expect(within(alert).getByText("Couldn't load some of your jobs")).toBeInTheDocument()
    expect(stage("Offer: couldn't load")).toHaveTextContent('?')
    expect(titlesIn('Saved')).toEqual(['Backend Engineer'])

    failing = false
    await user.click(within(alert).getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument(), LOAD_WAIT)
    expect(stage('Offer: 0 jobs')).toBeInTheDocument()
  }, 20_000)

  it('loads a status of more than 100 jobs 100 at a time', async () => {
    const user = userEvent.setup()
    const jobs = makeJobs(101)
    const { fake } = openTracker((fake) => jobs.forEach((job, index) => track(fake, job, 'SAVED', { id: appId(1000 + index) })), jobs)

    await waitFor(() => expect(allTitles()).toHaveLength(100), LOAD_WAIT)
    const more = screen.getByRole('button', { name: 'Show more (1 left)' })

    await user.click(more)

    await waitFor(() => expect(allTitles()).toHaveLength(101), LOAD_WAIT)
    expect(screen.queryByRole('button', { name: /Show more/ })).not.toBeInTheDocument()
    const pages = fake.applicationRequests.filter((url) => url.searchParams.get('status') === 'SAVED').map((url) => url.searchParams.get('page'))
    expect(pages).toContain('2')
  }, 20_000)
})

describe('Manage selected', () => {
  it('is not offered until a row is ticked, and the master checkbox ticks every row', async () => {
    const user = userEvent.setup()
    openTracker(fourJobs)
    await loaded()
    expect(screen.queryByRole('button', { name: /Manage selected/ })).not.toBeInTheDocument()
    expect(screen.getByText('0 selected')).toBeInTheDocument()

    await user.click(screen.getByRole('checkbox', { name: 'Select all jobs' }))

    expect(screen.getByText('4 selected')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Manage selected/ })).toBeInTheDocument()
  })

  it('un-ticks a row that the filter hides', async () => {
    const user = userEvent.setup()
    openTracker(fourJobs)
    await loaded()
    await user.click(screen.getByRole('checkbox', { name: 'Select Job 1' }))
    expect(screen.getByText('1 selected')).toBeInTheDocument()

    await user.click(stage('Interview: 1 job'))

    expect(screen.getByText('0 selected')).toBeInTheDocument()
  })

  it('changes the status of every ticked row with one request each and one message', async () => {
    const user = userEvent.setup()
    const { fake } = openTracker(fourJobs)
    await loaded()
    await user.click(screen.getByRole('checkbox', { name: 'Select Job 1' }))
    await user.click(screen.getByRole('checkbox', { name: 'Select Job 2' }))

    await openManageMenu(user)
    await screen.findByRole('menuitem', { name: 'Status' })
    // Down to Status, right to open it (Saved has focus), three more down is Interview.
    await user.keyboard('{ArrowDown}{ArrowRight}{ArrowDown}{ArrowDown}{ArrowDown}{Enter}')

    await waitFor(() => expect(fake.patches).toHaveLength(2), LOAD_WAIT)
    expect(fake.patches.map((patch) => patch.body)).toEqual([{ status: 'INTERVIEW' }, { status: 'INTERVIEW' }])
    await waitFor(() => expect(titlesIn('Interview').sort()).toEqual(['Job 1', 'Job 2', 'Job 3']), LOAD_WAIT)
    expect(toastSuccess).toHaveBeenCalledTimes(1)
    expect(toastSuccess).toHaveBeenCalledWith('Moved 2 jobs to Interview')
    // They are still in the table, so they stay ticked for the next action.
    expect(screen.getByText('2 selected')).toBeInTheDocument()
  })

  it('asks first, then removes every ticked row', async () => {
    const user = userEvent.setup()
    const { fake } = openTracker(fourJobs)
    await loaded()
    await user.click(screen.getByRole('checkbox', { name: 'Select Job 1' }))
    await user.click(screen.getByRole('checkbox', { name: 'Select Job 4' }))

    await openManageMenu(user)
    await user.click(await screen.findByRole('menuitem', { name: 'Remove from tracker' }))

    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText('Remove 2 jobs from your tracker?')).toBeInTheDocument()
    expect(fake.deletes).toEqual([])

    await user.click(within(dialog).getByRole('button', { name: 'Remove 2 jobs' }))

    await waitFor(() => expect(fake.deletes).toHaveLength(2), LOAD_WAIT)
    await waitFor(() => expect(allTitles().sort()).toEqual(['Job 2', 'Job 3']), LOAD_WAIT)
    expect(toastSuccess).toHaveBeenCalledWith('Removed 2 jobs from your tracker')
  })

  it('keeps everything when the question is cancelled', async () => {
    const user = userEvent.setup()
    const { fake } = openTracker(fourJobs)
    await loaded()
    await user.click(screen.getByRole('checkbox', { name: 'Select Job 1' }))

    await openManageMenu(user)
    await user.click(await screen.findByRole('menuitem', { name: 'Remove from tracker' }))
    await user.click(await screen.findByRole('button', { name: 'Cancel' }))

    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(fake.deletes).toEqual([])
    expect(allTitles()).toHaveLength(4)
    expect(screen.getByText('1 selected')).toBeInTheDocument()
  })
})
