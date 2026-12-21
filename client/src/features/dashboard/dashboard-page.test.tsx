import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay, http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'
import { dashboardKeys } from '@/features/dashboard/dashboard-api'
import {
  COUNTING_NOTES,
  NOTES_TITLE,
  STAT_CAPTIONS,
  STAT_LABELS,
} from '@/features/dashboard/dashboard-copy'
import { meSignedIn } from '@/test/auth-handlers'
import {
  dashboardMalformed,
  dashboardNormal,
  dashboardOk,
  dashboardZero,
} from '@/test/dashboard-handlers'
import { server } from '@/test/msw-server'
import { renderApp } from '@/test/render'
import type { DashboardData } from '@/features/dashboard/dashboard-api'

// The production retry policy applies to a failed load (two retries, 1 s then 2 s apart), so the error state
// appears after about 3 seconds. The tests wait for that instead of changing the policy.
const GIVE_UP_WAIT = { timeout: 6000 }
const SLOW_TEST_TIMEOUT = 15_000

// A little more than the 1 s default: the session answer and the dashboard answer come one after the other.
const LOAD_WAIT = { timeout: 3000 }
const heading = () => screen.findByRole('heading', { level: 1, name: 'Dashboard' }, LOAD_WAIT)
const loadedBoard = () => screen.findByRole('list', { name: 'Your tracker by status' }, LOAD_WAIT)

/** The definition list cell of one of the four numbers: its value and its caption. */
function statCell(label: string) {
  const term = screen.getByText(label, { selector: 'dt' })
  const cell = term.parentElement
  if (!cell) throw new Error(`no cell for ${label}`)
  const [value, caption] = within(cell).getAllByRole('definition')
  return { value: value?.textContent, caption: caption?.textContent }
}

const lane = (status: string) => {
  const found = within(screen.getByRole('list', { name: 'Your tracker by status' }))
    .getAllByRole('listitem')
    .find((item) => item.getAttribute('data-lane') === status)
  if (!found) throw new Error(`no lane ${status}`)
  return found
}

describe('dashboard page', () => {
  it('shows the four numbers from their own fields, with their definitions', async () => {
    server.use(meSignedIn(), dashboardOk())
    renderApp('/')
    await loadedBoard()

    expect(statCell(STAT_LABELS.saved)).toEqual({ value: '3', caption: STAT_CAPTIONS.saved })
    expect(statCell(STAT_LABELS.applications)).toEqual({ value: '5', caption: STAT_CAPTIONS.applications })
    expect(statCell(STAT_LABELS.interviews)).toEqual({ value: '1', caption: STAT_CAPTIONS.interviews })
    expect(statCell(STAT_LABELS.jobsContributed)).toEqual({ value: '2', caption: STAT_CAPTIONS.jobsContributed })
  })

  it('uses the exact help text for the definitions', async () => {
    server.use(meSignedIn(), dashboardOk())
    renderApp('/')
    await loadedBoard()

    expect(STAT_CAPTIONS).toEqual({
      saved: 'Jobs in your tracker with the status Saved.',
      applications: 'Everything in your tracker except Saved.',
      interviews: 'Applications in Interview right now.',
      jobsContributed: "Jobs you added and haven't deleted, whoever can see them.",
    })
    for (const caption of Object.values(STAT_CAPTIONS)) expect(screen.getByText(caption)).toBeVisible()
  })

  it('has the counting rules in a closed disclosure that opens', async () => {
    server.use(meSignedIn(), dashboardOk())
    renderApp('/')
    await loadedBoard()

    const summary = screen.getByText(NOTES_TITLE)
    const details = summary.closest('details')
    expect(details).not.toBeNull()
    expect(details).not.toHaveAttribute('open')
    expect(COUNTING_NOTES).toHaveLength(4)

    await userEvent.click(summary)

    expect(details).toHaveAttribute('open')
    for (const note of COUNTING_NOTES) expect(screen.getByText(note)).toBeVisible()
    expect(screen.getByText(/hides or removes it, until you delete it/)).toBeVisible()
    expect(screen.getByText(/doesn't keep a history of status changes/)).toBeVisible()
  })

  it('shows the seven lanes with their counts and the tracker total', async () => {
    server.use(meSignedIn(), dashboardOk())
    renderApp('/')
    await loadedBoard()

    expect(screen.getAllByRole('listitem').filter((item) => item.hasAttribute('data-lane'))).toHaveLength(7)
    expect(lane('SAVED')).toHaveTextContent('3 jobs')
    expect(lane('INTERVIEW')).toHaveTextContent('1 job')
    expect(lane('ASSESSMENT')).toHaveTextContent('None')
    expect(screen.getByText('8 in your tracker')).toBeInTheDocument()
  })

  it('has a sensible heading outline: Dashboard, Summary, then the board', async () => {
    server.use(meSignedIn(), dashboardOk())
    renderApp('/')
    await loadedBoard()

    const headings = screen.getAllByRole('heading').map((item) => [item.tagName, item.textContent])
    expect(headings).toEqual([
      ['H1', 'Dashboard'],
      ['H2', 'Summary'],
      ['H2', 'Your tracker by status'],
    ])
  })

  it('writes large numbers in full', async () => {
    const big: DashboardData = {
      counts: { saved: 1200, applications: 345, interviews: 7, jobsContributed: 20000 },
      applicationsByStatus: { ...dashboardZero.applicationsByStatus, SAVED: 1200, APPLIED: 345 },
    }
    server.use(meSignedIn(), dashboardOk(big))
    renderApp('/')
    await loadedBoard()

    expect(statCell('Saved').value).toBe('1200')
    expect(statCell('Jobs contributed').value).toBe('20000')
    expect(screen.getByText('1545 in your tracker')).toBeInTheDocument()
  })
})

describe('dashboard page: empty', () => {
  it('shows zeros and an empty-tracker message, without the lanes, for a new account', async () => {
    server.use(meSignedIn(), dashboardOk(dashboardZero))
    renderApp('/')

    expect(await screen.findByRole('heading', { level: 3, name: 'Nothing in your tracker yet' }, LOAD_WAIT)).toBeInTheDocument()
    expect(screen.getByText('Jobs you save and apply to are counted here.')).toBeInTheDocument()
    expect(statCell('Saved').value).toBe('0')
    expect(statCell('Applications').value).toBe('0')
    expect(statCell('Interviews').value).toBe('0')
    expect(statCell('Jobs contributed').value).toBe('0')
    expect(screen.queryByRole('list', { name: 'Your tracker by status' })).not.toBeInTheDocument()
    expect(screen.queryByText(/in your tracker$/)).not.toBeInTheDocument()
    // The one thing to do about an empty tracker: find jobs. No other link or button on the page.
    const main = within(screen.getByRole('main'))
    expect(main.getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href')])).toEqual([['Explore jobs', '/explore']])
    expect(main.queryByRole('button')).not.toBeInTheDocument()
  })

  it('does not offer to explore jobs once the tracker has jobs', async () => {
    server.use(meSignedIn(), dashboardOk())
    renderApp('/')
    await loadedBoard()

    expect(within(screen.getByRole('main')).queryByRole('link', { name: 'Explore jobs' })).not.toBeInTheDocument()
  })

  it('still shows the empty tracker when only jobs contributed is above zero', async () => {
    const onlyContributed: DashboardData = { ...dashboardZero, counts: { ...dashboardZero.counts, jobsContributed: 2 } }
    server.use(meSignedIn(), dashboardOk(onlyContributed))
    renderApp('/')

    expect(await screen.findByRole('heading', { name: 'Nothing in your tracker yet' }, LOAD_WAIT)).toBeInTheDocument()
    expect(statCell('Jobs contributed').value).toBe('2')
    expect(statCell('Saved').value).toBe('0')
  })

  it('shows the lanes, with "None" in the empty ones, when a single status has a job', async () => {
    const onlyOffer: DashboardData = {
      counts: { saved: 0, applications: 1, interviews: 0, jobsContributed: 0 },
      applicationsByStatus: { ...dashboardZero.applicationsByStatus, OFFER: 1 },
    }
    server.use(meSignedIn(), dashboardOk(onlyOffer))
    renderApp('/')
    await loadedBoard()

    expect(lane('OFFER')).toHaveTextContent('1 job')
    expect(screen.getAllByText('None')).toHaveLength(6)
    expect(screen.queryByRole('heading', { name: 'Nothing in your tracker yet' })).not.toBeInTheDocument()
    expect(screen.getByText('1 in your tracker')).toBeInTheDocument()
  })
})

describe('dashboard page: loading', () => {
  it('shows the title at once and announces loading until the numbers arrive', async () => {
    server.use(
      meSignedIn(),
      http.get('*/api/dashboard', async () => {
        await delay(80)
        return HttpResponse.json({ success: true, data: dashboardNormal })
      }),
    )
    renderApp('/')

    expect(await heading()).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Loading your dashboard')
    expect(screen.queryByText('Saved', { selector: 'dt' })).not.toBeInTheDocument()

    await loadedBoard()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })
})

describe('dashboard page: failures', () => {
  it('shows an error with a retry, keeps the user signed in, and recovers when the server is back', async () => {
    let failing = true
    server.use(
      meSignedIn(),
      http.get('*/api/dashboard', async () => {
        await delay(60)
        return failing
          ? HttpResponse.json(
              { success: false, error: { code: 'INTERNAL_SERVER_ERROR', message: 'Something went wrong' } },
              { status: 500 },
            )
          : HttpResponse.json({ success: true, data: dashboardNormal })
      }),
    )
    const { router } = renderApp('/')

    const alert = await screen.findByRole('alert', {}, GIVE_UP_WAIT)
    expect(within(alert).getByRole('heading', { name: "Couldn't load your dashboard" })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/')
    expect(screen.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeInTheDocument()
    expect(screen.queryByText('Saved', { selector: 'dt' })).not.toBeInTheDocument()
    failing = false

    await userEvent.click(within(alert).getByRole('button', { name: 'Try again' }))

    // While it retries the error stays on screen, so the focused button is not swapped for a skeleton.
    expect(await screen.findByRole('button', { name: 'Trying again…' })).toBeDisabled()
    expect(await loadedBoard()).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(statCell('Saved').value).toBe('3')
  }, SLOW_TEST_TIMEOUT)

  it('shows the same error when the network is down', async () => {
    server.use(meSignedIn(), http.get('*/api/dashboard', () => HttpResponse.error()))
    renderApp('/')

    const alert = await screen.findByRole('alert', {}, GIVE_UP_WAIT)
    expect(alert).toHaveTextContent('JobVault could not be reached')
    expect(within(alert).getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  }, SLOW_TEST_TIMEOUT)

  it('shows an error, not a crash, when the server answers with the wrong shape', async () => {
    server.use(meSignedIn(), dashboardMalformed({ counts: { saved: 'three' } }))
    renderApp('/')

    const alert = await screen.findByRole('alert', {}, GIVE_UP_WAIT)
    expect(alert).toHaveTextContent('The server sent an answer the app could not read')
    expect(screen.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeInTheDocument()
  }, SLOW_TEST_TIMEOUT)

  it('ends the session when the dashboard answers 401 UNAUTHORIZED', async () => {
    server.use(
      meSignedIn(),
      http.get('*/api/dashboard', () =>
        HttpResponse.json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Authentication required' } }, { status: 401 }),
      ),
    )
    const { router } = renderApp('/')

    expect(await screen.findByRole('heading', { level: 1, name: 'Sign in to JobVault' }, LOAD_WAIT)).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/login')
  })

  it('keeps the numbers on screen when a later refresh fails', async () => {
    let failing = false
    server.use(
      meSignedIn(),
      http.get('*/api/dashboard', () =>
        failing
          ? HttpResponse.json({ success: false, error: { code: 'INTERNAL_SERVER_ERROR', message: 'x' } }, { status: 500 })
          : HttpResponse.json({ success: true, data: dashboardNormal }),
      ),
    )
    const { queryClient } = renderApp('/')
    await loadedBoard()
    failing = true

    await queryClient.refetchQueries({ queryKey: dashboardKeys.all })

    await waitFor(() => expect(queryClient.getQueryState(dashboardKeys.all)?.status).toBe('error'))
    expect(statCell('Saved').value).toBe('3')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  }, SLOW_TEST_TIMEOUT)
})
