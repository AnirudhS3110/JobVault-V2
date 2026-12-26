import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'
import type { Job, JobFilters } from '@/features/jobs/job-schemas'
import { formatDate } from '@/lib/format-date'
import { meSignedIn } from '@/test/auth-handlers'
import { setViewport } from '@/test/browser-stubs'
import { server } from '@/test/msw-server'
import { renderApp } from '@/test/render'
import {
  exploreFails,
  exploreRaw,
  exploreUnauthorized,
  fakeJobsServer,
  filterOption,
  filtersFail,
  makeJob,
  makeJobFilters,
  makeJobs,
} from '@/test/jobs-handlers'

// A failed load is retried twice by the production policy (1 s, then 2 s), so the error appears after about 3 s.
const GIVE_UP_WAIT = { timeout: 6000 }
const SLOW_TEST_TIMEOUT = 15_000
const LOAD_WAIT = { timeout: 3000 }

const jobsList = () => screen.findByRole('list', { name: 'Jobs' }, LOAD_WAIT)
const rowTitles = () => within(screen.getByRole('list', { name: 'Jobs' })).getAllByRole('heading', { level: 2 }).map((h) => h.textContent)

function openExplore(path = '/explore', jobs = makeJobs(3), options: { filters?: Partial<JobFilters> } = {}) {
  const fake = fakeJobsServer(jobs, options)
  server.use(meSignedIn(), ...fake.handlers)
  return { fake, ...renderApp(path) }
}

const panel = () => screen.getByRole('complementary', { name: 'Job filters' })

describe('Explore page: the list', () => {
  it('lists public jobs in the order the server sent them, with the facts of each', async () => {
    openExplore('/explore', [makeJob({ id: 'a'.repeat(24), title: 'Backend Engineer', company: 'Acme', location: 'Remote', employmentType: 'Full-time', skills: ['Node.js', 'MongoDB'] }), ...makeJobs(2)])
    await jobsList()

    expect(rowTitles()).toEqual(['Backend Engineer', 'Job 1', 'Job 2'])
    const first = screen.getAllByRole('listitem').find((item) => within(item).queryByText('Backend Engineer'))
    expect(first).toBeDefined()
    expect(within(first as HTMLElement).getByText('Acme')).toBeInTheDocument()
    expect(within(first as HTMLElement).getByText('Remote')).toBeInTheDocument()
    expect(within(first as HTMLElement).getByText('Full-time')).toBeInTheDocument()
    expect(within(first as HTMLElement).getByText('Node.js')).toBeInTheDocument()
    expect(within(first as HTMLElement).getByText('Jane Doe')).toBeInTheDocument()
    const posted = (first as HTMLElement).querySelector('time')
    expect(posted).toHaveAttribute('dateTime', '2026-12-15T12:00:00.000Z')
    expect(posted).toHaveAttribute('title', '15 Dec 2026')
    expect(posted?.textContent).toMatch(/\d+ days ago/)
  })

  it('links each job to its own page and says how many there are', async () => {
    openExplore()
    await jobsList()

    expect(screen.getByRole('link', { name: 'Job 2' })).toHaveAttribute('href', '/jobs/000000000000000000000002')
    expect(screen.getByRole('status')).toHaveTextContent('1 - 3 of 3 jobs')
  })

  it('shows the Explore item as the current page in the navigation', async () => {
    openExplore()
    await jobsList()

    expect(screen.getAllByRole('link', { name: 'Explore' }).some((link) => link.getAttribute('aria-current') === 'page')).toBe(true)
  })

  it('shows text that looks like HTML or a script as plain text', async () => {
    const evil = '<img src=x onerror=alert(1)><script>alert(2)</script>'
    openExplore('/explore', [makeJob({ title: evil, company: '<b>Corp</b>', location: '<i>Here</i>', skills: ['<u>skill</u>'], createdBy: { name: '<s>Mallory</s>', profilePicture: null } })])
    await jobsList()

    for (const text of [evil, '<b>Corp</b>', '<i>Here</i>', '<u>skill</u>', '<s>Mallory</s>']) {
      expect(screen.getByText(text)).toBeInTheDocument()
    }
    expect(document.querySelector('main img, main script, main b, main i, main u, main s')).toBeNull()
  })

  it('shows at most four skills and counts the rest', async () => {
    openExplore('/explore', [makeJob({ skills: ['One', 'Two', 'Three', 'Four', 'Five', 'Six'] })])
    await jobsList()

    expect(screen.getByText('Four')).toBeInTheDocument()
    expect(screen.queryByText('Five')).not.toBeInTheDocument()
    expect(screen.getByText('+2 more')).toBeInTheDocument()
  })

  it('copes with a job that has no creator, no place and no dates', async () => {
    openExplore('/explore', [makeJob({ createdBy: null, location: null, employmentType: null, closingDate: null, skills: [] })])
    await jobsList()

    expect(screen.getByText('Unknown contributor')).toBeInTheDocument()
  })

  it('marks a job whose closing date has passed', async () => {
    openExplore('/explore', [makeJob({ closingDate: '2020-01-31T00:00:00.000Z' })])
    await jobsList()

    expect(screen.getByText('Closed 31 Jan 2020')).toBeInTheDocument()
  })
})

describe('Explore page: search', () => {
  it('puts the search in the URL and asks the server for it once typing pauses', async () => {
    const user = userEvent.setup()
    const { fake, router } = openExplore('/explore', [makeJob({ title: 'Data Analyst', id: 'b'.repeat(24) }), ...makeJobs(2)])
    await jobsList()

    await user.type(screen.getByRole('searchbox', { name: 'Search jobs' }), 'data')

    await waitFor(() => expect(router.state.location.search).toBe('?q=data'), LOAD_WAIT)
    await waitFor(() => expect(rowTitles()).toEqual(['Data Analyst']), LOAD_WAIT)
    expect(fake.listRequests.at(-1)?.searchParams.get('q')).toBe('data')
    // One request for the word, not one per letter.
    expect(fake.listRequests.filter((url) => url.searchParams.has('q'))).toHaveLength(1)
  })

  it('searches at once on Enter', async () => {
    const user = userEvent.setup()
    const { router } = openExplore()
    await jobsList()

    await user.type(screen.getByRole('searchbox', { name: 'Search jobs' }), 'job 2{Enter}')

    expect(router.state.location.search).toBe('?q=job+2')
  })

  it('sends the search trimmed and goes back to page 1', async () => {
    const user = userEvent.setup()
    const { fake, router } = openExplore('/explore?page=2', makeJobs(45))
    await jobsList()

    await user.type(screen.getByRole('searchbox', { name: 'Search jobs' }), '  job 1  {Enter}')

    expect(router.state.location.search).toBe('?q=job+1')
    await waitFor(() => expect(fake.listRequests.at(-1)?.searchParams.get('q')).toBe('job 1'), LOAD_WAIT)
    expect(fake.listRequests.at(-1)?.searchParams.get('page')).toBe('1')
  })

  it('does not search for blanks', async () => {
    const user = userEvent.setup()
    const { router } = openExplore()
    await jobsList()

    await user.type(screen.getByRole('searchbox', { name: 'Search jobs' }), '   {Enter}')

    expect(router.state.location.search).toBe('')
  })

  it('limits the text to 100 characters', async () => {
    openExplore()
    await jobsList()

    expect(screen.getByRole('searchbox', { name: 'Search jobs' })).toHaveAttribute('maxlength', '100')
  })

  it('reads the search from the URL and shows it in the box', async () => {
    const { fake } = openExplore('/explore?q=job%203')
    await jobsList()

    expect(screen.getByRole('searchbox', { name: 'Search jobs' })).toHaveValue('job 3')
    expect(fake.listRequests[0]?.searchParams.get('q')).toBe('job 3')
    expect(rowTitles()).toEqual(['Job 3'])
    expect(screen.getByRole('status')).toHaveTextContent('1 job matching “job 3”')
  })

  it('says that only the first five words count once there are more', async () => {
    const user = userEvent.setup()
    openExplore()
    await jobsList()
    const box = screen.getByRole('searchbox', { name: 'Search jobs' })

    await user.type(box, 'one two three four five')
    expect(screen.queryByText(/Only the first 5 words/)).not.toBeInTheDocument()

    await user.type(box, ' six')
    expect(screen.getByText(/Only the first 5 words/)).toBeInTheDocument()
  })

  it('clears the search with the clear button', async () => {
    const user = userEvent.setup()
    const { router } = openExplore('/explore?q=job%203')
    await jobsList()

    await user.click(screen.getByRole('button', { name: 'Clear the search box' }))

    expect(router.state.location.search).toBe('')
    expect(screen.getByRole('searchbox', { name: 'Search jobs' })).toHaveValue('')
    await waitFor(() => expect(rowTitles()).toHaveLength(3), LOAD_WAIT)
  })

  it('follows the back button: the box shows the earlier search again', async () => {
    const user = userEvent.setup()
    const { router } = openExplore('/explore?q=job%201')
    await jobsList()
    await user.clear(screen.getByRole('searchbox', { name: 'Search jobs' }))
    await user.type(screen.getByRole('searchbox', { name: 'Search jobs' }), 'job 2{Enter}')
    await waitFor(() => expect(rowTitles()).toEqual(['Job 2']), LOAD_WAIT)

    await router.navigate('/explore?q=job%201')

    await waitFor(() => expect(screen.getByRole('searchbox', { name: 'Search jobs' })).toHaveValue('job 1'), LOAD_WAIT)
  })

  it('says nothing matched, repeats the search as text and offers to clear it', async () => {
    const user = userEvent.setup()
    const { router } = openExplore('/explore?q=%3Cb%3Enothing')
    expect(await screen.findByRole('heading', { name: 'No jobs match your search' }, LOAD_WAIT)).toBeInTheDocument()
    expect(screen.getByText(/Nothing matched “<b>nothing”/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Clear search' }))

    expect(router.state.location.search).toBe('')
  })
})

describe('Explore page: pages', () => {
  it('goes to the next page, puts it in the URL and asks the server for it', async () => {
    const user = userEvent.setup()
    const { fake, router } = openExplore('/explore', makeJobs(45))
    await jobsList()
    expect(screen.getByText('Page 1 of 3')).toBeInTheDocument()
    expect(rowTitles()).toHaveLength(20)

    await user.click(screen.getByRole('button', { name: /Next/ }))

    await waitFor(() => expect(router.state.location.search).toBe('?page=2'))
    await waitFor(() => expect(rowTitles()[0]).toBe('Job 21'), LOAD_WAIT)
    expect(fake.listRequests.at(-1)?.searchParams.get('page')).toBe('2')
    expect(screen.getByText('Page 2 of 3')).toBeInTheDocument()
  })

  it('keeps the search when changing page', async () => {
    const user = userEvent.setup()
    const { router } = openExplore('/explore?q=job', makeJobs(45))
    await jobsList()

    await user.click(screen.getByRole('button', { name: /Next/ }))

    await waitFor(() => expect(router.state.location.search).toBe('?q=job&page=2'))
  })

  it('opens the page named in the URL', async () => {
    openExplore('/explore?page=3', makeJobs(45))
    await jobsList()

    expect(rowTitles()).toEqual(['Job 41', 'Job 42', 'Job 43', 'Job 44', 'Job 45'])
    expect(screen.getByText('Page 3 of 3')).toBeInTheDocument()
  })

  it.each(['abc', '0', '-2', '1.5', ''])('treats ?page=%s as page 1', async (value) => {
    const { fake } = openExplore(`/explore?page=${value}`, makeJobs(45))
    await jobsList()

    expect(fake.listRequests[0]?.searchParams.get('page')).toBe('1')
  })

  it('shows no pagination when everything fits one page', async () => {
    openExplore()
    await jobsList()

    expect(screen.queryByRole('navigation', { name: 'Pagination' })).not.toBeInTheDocument()
  })

  it('offers the first page when the page number is past the end', async () => {
    const user = userEvent.setup()
    const { router } = openExplore('/explore?page=9', makeJobs(45))
    expect(await screen.findByRole('heading', { name: 'No jobs on this page' }, LOAD_WAIT)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Go to first page' }))

    await waitFor(() => expect(router.state.location.search).toBe(''))
    await jobsList()
  })
})

describe('Explore page: filters', () => {
  const options = {
    department: [filterOption('SOFTWARE_ENGINEERING', 12), filterOption('DESIGN', 4)],
    workMode: [filterOption('REMOTE', 8)],
    experience: { count: 20 },
    location: [
      filterOption('Bengaluru', 5),
      filterOption('Pune', 2),
      filterOption('Mumbai', 1),
      filterOption('Delhi', 1),
      filterOption('Chennai', 1),
    ],
    jobType: [filterOption('FULL_TIME', 10)],
    salary: [filterOption('6-10', 3)],
    stipend: [filterOption('UNPAID', 2)],
    duration: [filterOption('6', 3)],
    skill: [filterOption('React', 8)],
    postedWithin: [filterOption('7', 20), filterOption('1', 5), filterOption('30', 21)],
    openOnly: { count: 2 },
  }

  it('shows every section in order with counts, folds, and keeps chosen options visible', async () => {
    const user = userEvent.setup()
    openExplore('/explore', makeJobs(3), { filters: options })
    await jobsList()
    const panelEl = panel()

    expect(within(panelEl).getByRole('heading', { name: 'All Filters' })).toBeInTheDocument()
    expect(within(panelEl).getByText('Applied (0)')).toBeInTheDocument()
    expect(within(panelEl).getByRole('button', { name: 'Clear all' })).toBeDisabled()
    expect(await within(panelEl).findByRole('checkbox', { name: /Software Engineering/ }, LOAD_WAIT)).toBeInTheDocument()
    expect(within(panelEl).getByText('(12)')).toBeInTheDocument()
    expect(within(panelEl).getByRole('checkbox', { name: 'Hide closed jobs (2)' })).toBeInTheDocument()
    expect(within(panelEl).getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent)).toEqual([
      'Department',
      'Work mode',
      'Experience',
      'Location',
      'Job type',
      'Salary',
      'Stipend',
      'Duration',
      'Skills',
      'Date posted',
    ])

    // Four options, then View more; chosen options outside the first four stay visible.
    expect(within(panelEl).queryByRole('checkbox', { name: /Chennai/ })).not.toBeInTheDocument()
    await user.click(within(panelEl).getByRole('button', { name: 'View more' }))
    expect(within(panelEl).getByRole('checkbox', { name: /Chennai/ })).toBeInTheDocument()
    expect(within(panelEl).getByRole('button', { name: 'View less' })).toBeInTheDocument()
    await user.click(within(panelEl).getByRole('button', { name: 'View less' }))
    expect(within(panelEl).queryByRole('checkbox', { name: /Chennai/ })).not.toBeInTheDocument()

    // Each section folds with aria-expanded.
    const departmentToggle = within(panelEl).getByRole('button', { name: 'Department' })
    expect(departmentToggle).toHaveAttribute('aria-expanded', 'true')
    await user.click(departmentToggle)
    expect(departmentToggle).toHaveAttribute('aria-expanded', 'false')
    expect(within(panelEl).queryByRole('checkbox', { name: /Software Engineering/ })).not.toBeInTheDocument()
    await user.click(departmentToggle)
    expect(within(panelEl).getByRole('checkbox', { name: /Software Engineering/ })).toBeInTheDocument()
  })

  it('hides sections that have no options', async () => {
    openExplore('/explore', makeJobs(3), { filters: makeJobFilters() })
    await jobsList()
    const panelEl = panel()
    await within(panelEl).findByRole('checkbox', { name: /Hide closed jobs/ }, LOAD_WAIT)
    expect(within(panelEl).queryAllByRole('heading', { level: 3 })).toHaveLength(0)
  })

  it('keeps a chosen value from a shared link visible with a 0 count and lets it be removed', async () => {
    const user = userEvent.setup()
    const jobs = [makeJob({ location: 'Atlantis' })]
    const { router } = openExplore('/explore?location=Atlantis', jobs, {
      filters: { location: [filterOption('Bengaluru', 5)] },
    })
    await jobsList()
    const atlantis = await within(panel()).findByRole('checkbox', { name: 'Atlantis (0)' }, LOAD_WAIT)
    expect(atlantis).toBeChecked()

    await user.click(atlantis)

    expect(router.state.location.search).toBe('')
  })

  it('sends repeated keys, goes back to page 1 on a filter change, and keeps filters when paging', async () => {
    const user = userEvent.setup()
    const jobs = makeJobs(45).map((job) => ({ ...job, department: 'DESIGN' as const }))
    const { fake, router } = openExplore('/explore?page=2', jobs, {
      filters: { department: [filterOption('DESIGN', 30), filterOption('SALES', 5)] },
    })
    await jobsList()

    const design = await within(panel()).findByRole('checkbox', { name: 'Design & Creative (30)' }, LOAD_WAIT)
    await user.click(design)

    await waitFor(() => expect(router.state.location.search).toBe('?department=DESIGN'))
    expect(within(panel()).getByText('Applied (1)')).toBeInTheDocument()
    await waitFor(() => expect(fake.listRequests.at(-1)?.searchParams.get('page')).toBe('1'), LOAD_WAIT)
    expect(fake.listRequests.at(-1)?.searchParams.getAll('department')).toEqual(['DESIGN'])
    expect(fake.listRequests.at(-1)?.search).not.toContain('%5B')

    await user.click(screen.getByRole('button', { name: /Next/ }))
    await waitFor(() => expect(router.state.location.search).toBe('?department=DESIGN&page=2'))
    expect(fake.listRequests.at(-1)?.searchParams.get('page')).toBe('2')
    expect(fake.listRequests.at(-1)?.searchParams.getAll('department')).toEqual(['DESIGN'])

    await user.click(within(panel()).getByRole('checkbox', { name: 'Sales & Business Development (5)' }))
    await waitFor(() => expect(router.state.location.search).not.toContain('page='))
    expect(new URLSearchParams(router.state.location.search).getAll('department')).toEqual(['DESIGN', 'SALES'])
    expect(fake.listRequests.at(-1)?.searchParams.getAll('department')).toEqual(['DESIGN', 'SALES'])
    expect(fake.listRequests.at(-1)?.searchParams.get('page')).toBe('1')
  })

  it('clears every filter and the page, but keeps q', async () => {
    const user = userEvent.setup()
    const jobs = makeJobs(45).map((job) => ({ ...job, department: 'DESIGN' as const }))
    const { fake, router } = openExplore('/explore?q=job&department=DESIGN&openOnly=true&page=2', jobs, {
      filters: { department: [filterOption('DESIGN', 30)] },
    })
    await jobsList()
    expect(within(panel()).getByText('Applied (2)')).toBeInTheDocument()

    await user.click(within(panel()).getByRole('button', { name: 'Clear all' }))

    await waitFor(() => expect(router.state.location.search).toBe('?q=job'))
    expect(within(panel()).getByText('Applied (0)')).toBeInTheDocument()
    await waitFor(() => expect(fake.listRequests.at(-1)?.searchParams.get('page')).toBe('1'), LOAD_WAIT)
    const last = fake.listRequests.at(-1)
    expect(last?.searchParams.get('q')).toBe('job')
    expect(last?.searchParams.getAll('department')).toEqual([])
    expect(last?.searchParams.has('openOnly')).toBe(false)
  })

  it('changes the experience slider on release or pause, with years or Any as its value text', async () => {
    const { router, fake } = openExplore('/explore', makeJobs(3), { filters: { experience: { count: 10 } } })
    await jobsList()
    const slider = await within(panel()).findByRole('slider', { name: 'Experience' }, LOAD_WAIT)
    expect(slider).toHaveAttribute('aria-valuetext', 'Any')
    expect(within(panel()).getByText('0 Yrs')).toBeInTheDocument()

    fireEvent.change(slider, { target: { value: '3' } })
    expect(router.state.location.search).toBe('')
    expect(slider).toHaveAttribute('aria-valuetext', '3 years')
    expect(within(panel()).getByText('3 Yrs')).toBeInTheDocument()

    fireEvent.mouseUp(slider)
    await waitFor(() => expect(router.state.location.search).toBe('?experience=3'))
    await waitFor(() => expect(fake.listRequests.at(-1)?.searchParams.get('experience')).toBe('3'), LOAD_WAIT)

    fireEvent.change(slider, { target: { value: '4' } })
    await waitFor(() => expect(router.state.location.search).toBe('?experience=4'), { timeout: 1500 })

    fireEvent.change(slider, { target: { value: '21' } })
    expect(slider).toHaveValue('21')
    expect(slider).toHaveAttribute('aria-valuetext', 'Any')
    fireEvent.mouseUp(slider)
    await waitFor(() => expect(router.state.location.search).toBe(''))
    expect(slider).toHaveAttribute('aria-valuetext', 'Any')

    fireEvent.change(slider, { target: { value: '0' } })
    fireEvent.mouseUp(slider)
    await waitFor(() => expect(router.state.location.search).toBe('?experience=0'))
    expect(slider).toHaveAttribute('aria-valuetext', '0 years')
  })

  it('sorts by closing soonest, resets to page 1, and returns to newest', async () => {
    const user = userEvent.setup()
    const { fake, router } = openExplore('/explore?page=2', makeJobs(45))
    await jobsList()
    const sort = screen.getByRole('combobox', { name: 'Sort by' })
    expect(sort).toHaveValue('newest')

    await user.selectOptions(sort, 'closing')

    await waitFor(() => expect(router.state.location.search).toBe('?sort=closing'))
    await waitFor(() => expect(fake.listRequests.at(-1)?.searchParams.get('sort')).toBe('closing'), LOAD_WAIT)
    expect(fake.listRequests.at(-1)?.searchParams.get('page')).toBe('1')

    await user.selectOptions(sort, 'newest')
    await waitFor(() => expect(router.state.location.search).toBe(''))
    await waitFor(() => expect(fake.listRequests.at(-1)?.searchParams.has('sort')).toBe(false), LOAD_WAIT)
  })

  it('offers Clear all filters when filters match nothing, keeping q', async () => {
    const user = userEvent.setup()
    const { router } = openExplore('/explore?q=job&department=DESIGN', makeJobs(3), {
      filters: { department: [filterOption('DESIGN', 0)] },
    })

    expect(await screen.findByRole('heading', { name: 'No jobs match these filters' }, LOAD_WAIT)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Clear all filters' }))

    await waitFor(() => expect(router.state.location.search).toBe('?q=job'))
    await jobsList()
    expect(screen.getByRole('status')).toHaveTextContent('1 - 3 of 3 jobs matching “job”')
  })

  it(
    'still shows the list when filters fail, and the panel offers Retry',
    async () => {
      const user = userEvent.setup()
      const fake = fakeJobsServer(makeJobs(3), { filters: { department: [filterOption('DESIGN', 4)] } })
      server.use(meSignedIn(), filtersFail(), ...fake.handlers)
      renderApp('/explore')

      await jobsList()
      expect(await screen.findByRole('alert', {}, GIVE_UP_WAIT)).toHaveTextContent("Couldn't load filters")
      expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()

      server.resetHandlers(meSignedIn(), ...fake.handlers)
      await user.click(screen.getByRole('button', { name: 'Try again' }))

      expect(await within(panel()).findByRole('checkbox', { name: /Design & Creative/ }, LOAD_WAIT)).toBeInTheDocument()
    },
    SLOW_TEST_TIMEOUT,
  )

  it('shows the website filter above the results, keeps choices in repeated URL values, resets the page and clears with All', async () => {
    const user = userEvent.setup()
    const jobs = [
      makeJob({ id: 'a'.repeat(24), title: 'LinkedIn job', site: 'LINKEDIN' }),
      makeJob({ id: 'b'.repeat(24), title: 'Naukri job', site: 'NAUKRI' }),
      makeJob({ id: 'c'.repeat(24), title: 'Indeed job', site: 'INDEED' }),
    ]
    const { fake, router } = openExplore('/explore?page=2', jobs, {
      filters: { site: [filterOption('LINKEDIN', 2), filterOption('NAUKRI', 1), filterOption('INDEED', 1)] },
    })
    const group = await screen.findByRole('group', { name: 'Website' }, LOAD_WAIT)
    const all = within(group).getByRole('button', { name: 'All' })
    const linkedin = within(group).getByRole('button', { name: 'LinkedIn (2)' })
    const naukri = within(group).getByRole('button', { name: 'Naukri (1)' })
    expect(all).toHaveAttribute('aria-pressed', 'true')

    await user.click(linkedin)
    await waitFor(() => expect(router.state.location.search).toBe('?site=LINKEDIN'), LOAD_WAIT)
    expect(linkedin).toHaveAttribute('aria-pressed', 'true')
    expect(all).toHaveAttribute('aria-pressed', 'false')
    expect(fake.listRequests.at(-1)?.searchParams.getAll('site')).toEqual(['LINKEDIN'])
    expect(fake.listRequests.at(-1)?.searchParams.get('page')).toBe('1')
    expect(await screen.findByRole('link', { name: 'LinkedIn job' }, LOAD_WAIT)).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Naukri job' })).not.toBeInTheDocument()

    await user.click(naukri)
    await waitFor(() => expect(router.state.location.search).toBe('?site=LINKEDIN&site=NAUKRI'), LOAD_WAIT)
    expect(fake.listRequests.at(-1)?.searchParams.getAll('site')).toEqual(['LINKEDIN', 'NAUKRI'])
    expect(await screen.findByRole('link', { name: 'Naukri job' }, LOAD_WAIT)).toBeInTheDocument()

    await user.click(all)
    await waitFor(() => expect(router.state.location.search).toBe(''), LOAD_WAIT)
    expect(all).toHaveAttribute('aria-pressed', 'true')
    expect(fake.listRequests.at(-1)?.searchParams.has('site')).toBe(false)
    expect(await screen.findByRole('link', { name: 'Indeed job' }, LOAD_WAIT)).toBeInTheDocument()
  })

  it('counts a website choice as an active filter and clears it with Clear all', async () => {
    const user = userEvent.setup()
    setViewport(820)
    const jobs = [makeJob({ id: 'a'.repeat(24), title: 'LinkedIn job', site: 'LINKEDIN' })]
    const { router } = openExplore('/explore?site=LINKEDIN', jobs, {
      filters: { site: [filterOption('LINKEDIN', 1)] },
    })
    await jobsList()
    expect(screen.getByRole('button', { name: 'Filters (1)' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Filters (1)' }))
    const drawer = await screen.findByRole('dialog', { name: 'Filters' })
    expect(within(drawer).getByText('Applied (1)')).toBeInTheDocument()
    await user.click(within(drawer).getByRole('button', { name: 'Clear all' }))
    await waitFor(() => expect(router.state.location.search).toBe(''), LOAD_WAIT)
    await user.click(within(drawer).getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.getByRole('group', { name: 'Website' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('ignores unknown website values, shows nothing without options, and keeps the filter visible on narrow screens', async () => {
    const user = userEvent.setup()
    setViewport(360)
    const { fake } = openExplore('/explore?site=NOPE', [makeJob({ title: 'LinkedIn job', site: 'LINKEDIN' })], {
      filters: { site: [filterOption('LINKEDIN', 1)] },
    })
    const group = await screen.findByRole('group', { name: 'Website' }, LOAD_WAIT)
    expect(within(group).getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(group).getByRole('button', { name: 'LinkedIn (1)' })).toHaveAttribute('aria-pressed', 'false')
    await waitFor(() => expect(fake.listRequests.some((url) => url.searchParams.getAll('site').length > 0)).toBe(false), LOAD_WAIT)
    await user.click(screen.getByRole('button', { name: 'Filters (0)' }))
    expect(await screen.findByRole('dialog', { name: 'Filters' })).toBeInTheDocument()
  }, SLOW_TEST_TIMEOUT)

  it('shows no website filter when there are no website options', async () => {
    openExplore('/explore', [makeJob()])
    await jobsList()
    expect(screen.queryByRole('group', { name: 'Website' })).not.toBeInTheDocument()
  })

  it('opens the filters in the drawer on narrower screens, with a Filters (n) button', async () => {
    const user = userEvent.setup()
    setViewport(820)
    const jobs = makeJobs(3).map((job) => ({ ...job, department: 'DESIGN' as const }))
    const { router } = openExplore('/explore?department=DESIGN', jobs, {
      filters: { department: [filterOption('DESIGN', 30), filterOption('SALES', 5)] },
    })
    await jobsList()

    expect(screen.queryByRole('complementary', { name: 'Job filters' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Filters (1)' }))
    const drawer = await screen.findByRole('dialog', { name: 'Filters' })
    expect(within(drawer).getByRole('checkbox', { name: 'Design & Creative (30)' })).toBeChecked()
    expect(within(drawer).getByText('Applied (1)')).toBeInTheDocument()

    await user.click(within(drawer).getByRole('checkbox', { name: 'Sales & Business Development (5)' }))
    await waitFor(() => expect(router.state.location.search).toBe('?department=DESIGN&department=SALES'))
    expect(within(drawer).getByText('Applied (2)')).toBeInTheDocument()

    await user.click(within(drawer).getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })
})

describe('Explore page: job cards', () => {
  it('shows the company tile, relative date with full date, facts, dot-separated skills and Save', async () => {
    const threeDaysAgo = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString()
    const job: Job = makeJob({
      id: 'a'.repeat(24),
      title: 'Product Designer',
      company: 'Zeta Labs',
      experience: '3-5 years',
      salary: '₹8-12 LPA',
      location: 'Bengaluru',
      employmentType: 'Full-time',
      closingDate: '2099-01-31T00:00:00.000Z',
      skills: ['Figma', 'Research'],
      createdAt: threeDaysAgo,
    })
    openExplore('/explore', [job])
    await jobsList()
    const row = screen.getByRole('link', { name: 'Product Designer' }).closest('li') as HTMLElement
    expect(row).not.toBeNull()

    expect(within(row).getByText('Product Designer')).toBeInTheDocument()
    expect(within(row).getByText('Zeta Labs')).toBeInTheDocument()
    expect(within(row).getByText('Z')).toHaveAttribute('aria-hidden', 'true')
    for (const fact of ['3-5 years', '₹8-12 LPA', 'Bengaluru', 'Full-time', 'Closes 31 Jan 2099']) {
      expect(within(row).getByText(fact)).toBeInTheDocument()
    }
    const posted = row.querySelector('time')
    expect(posted).toHaveTextContent('3 days ago')
    expect(posted).toHaveAttribute('title', formatDate(threeDaysAgo))
    expect(within(row).getAllByText('•')).toHaveLength(1)
    expect(within(row).getByRole('button', { name: 'Save Product Designer' })).toBeInTheDocument()
  })
})

describe('Explore page: empty, loading and failing', () => {
  it('says there are no public jobs yet', async () => {
    openExplore('/explore', [])

    expect(await screen.findByRole('heading', { name: 'No public jobs yet' }, LOAD_WAIT)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Clear search' })).not.toBeInTheDocument()
  })

  it('announces loading while the first page is on its way', async () => {
    let release: () => void = () => undefined
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const fake = fakeJobsServer(makeJobs(2))
    server.use(
      meSignedIn(),
      http.get('*/api/jobs', async () => {
        await gate
        return HttpResponse.json({ success: true, data: { jobs: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 0 } } })
      }),
      ...fake.handlers,
    )
    renderApp('/explore')

    expect(await screen.findByText('Loading jobs…', {}, LOAD_WAIT)).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Jobs' })).not.toBeInTheDocument()
    release()
    expect(await screen.findByRole('heading', { name: 'No public jobs yet' }, LOAD_WAIT)).toBeInTheDocument()
  })

  it(
    'shows an error with a retry that loads the list',
    async () => {
      const user = userEvent.setup()
      const fake = fakeJobsServer(makeJobs(2))
      server.use(meSignedIn(), exploreFails(), ...fake.handlers)
      renderApp('/explore')
      expect(await screen.findByRole('alert', {}, GIVE_UP_WAIT)).toHaveTextContent("Couldn't load jobs")

      server.resetHandlers(meSignedIn(), ...fake.handlers)
      await user.click(screen.getByRole('button', { name: 'Try again' }))

      await jobsList()
      expect(rowTitles()).toEqual(['Job 1', 'Job 2'])
    },
    SLOW_TEST_TIMEOUT,
  )

  it(
    'shows an error, not a crash, when the server sends an answer of the wrong shape',
    async () => {
      server.use(meSignedIn(), exploreRaw({ jobs: [{ id: 7, title: null }], pagination: {} }))
      renderApp('/explore')

      const alert = await screen.findByRole('alert', {}, GIVE_UP_WAIT)
      expect(alert).toHaveTextContent("Couldn't load jobs")
      expect(alert).toHaveTextContent('could not read')
    },
    SLOW_TEST_TIMEOUT,
  )

  it('signs the user out when the server says the session is gone', async () => {
    server.use(meSignedIn(), exploreUnauthorized())
    const { router } = renderApp('/explore')

    await waitFor(() => expect(router.state.location.pathname).toBe('/login'), LOAD_WAIT)
  })
})
