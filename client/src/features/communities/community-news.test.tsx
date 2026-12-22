import { QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { StrictMode } from 'react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createAppQueryClient } from '@/app/app-query-client'
import { routes } from '@/app/routes'
import { ThemeProvider } from '@/app/theme-provider'
import { Toaster } from '@/components/shared/toaster'
import { CountBubble } from '@/components/shared/count-bubble'
import { AuthProvider } from '@/features/auth/auth-provider'
import type { Community } from '@/features/communities/community-schemas'
import { SIDEBAR_STORAGE_KEY } from '@/lib/sidebar'
import { meSignedIn } from '@/test/auth-handlers'
import { setViewport } from '@/test/browser-stubs'
import { COMMUNITY_ID, fakeCommunityServer, makeCommunity, makeMember } from '@/test/communities-handlers'
import { makeJob } from '@/test/jobs-handlers'
import { server } from '@/test/msw-server'
import { renderApp, renderWithTheme } from '@/test/render'

const WAIT = { timeout: 5000 }
const SLOW = 30_000
const COMMUNITY_PATH = `/communities/${COMMUNITY_ID}`

beforeEach(() => {
  server.use(meSignedIn())
})

describe('CountBubble', () => {
  it('shows nothing at 0', () => {
    const { container } = renderWithTheme(<CountBubble count={0} />)
    expect(container.querySelector('span')).toBeNull()
  })

  it('shows the count, hides it from assistive technology, and caps above 99', () => {
    const { rerender, container } = renderWithTheme(<CountBubble count={5} />)
    const bubble = screen.getByText('5')
    expect(bubble).toHaveAttribute('aria-hidden', 'true')
    expect(bubble).toHaveClass('bg-primary', 'text-primary-foreground', 'tabular-nums')

    rerender(
      <ThemeProvider>
        <CountBubble count={120} />
      </ThemeProvider>,
    )
    expect(screen.getByText('99+')).toBeInTheDocument()
    expect(container.querySelectorAll('span')).toHaveLength(1)
  })
})

function newJobs(total: number, communities: { id: string; count: number }[] = total > 0 ? [{ id: COMMUNITY_ID, count: total }] : []) {
  return http.get('*/api/communities/new-jobs', () =>
    HttpResponse.json({ success: true, data: { total, communities } }),
  )
}

describe('new job counts in the shell', () => {
  it('puts the bubble beside Communities in the wide sidebar, with a spoken label', async () => {
    setViewport(1440)
    server.use(newJobs(5))
    renderApp('/profile')

    const nav = await screen.findByRole('navigation', { name: 'Main' }, WAIT)
    const link = await within(nav).findByRole('link', { name: /^Communities/ }, WAIT)
    await waitFor(() => expect(within(link).getByText('5')).toBeInTheDocument(), WAIT)
    expect(link).toHaveAccessibleName('Communities 5 new jobs')
    expect(within(link).getByText('5')).toHaveAttribute('aria-hidden', 'true')
    expect(link).toHaveTextContent('5 new jobs')
  }, SLOW)

  it('puts the bubble on the icon corner when the sidebar is folded', async () => {
    setViewport(1440)
    window.localStorage.setItem(SIDEBAR_STORAGE_KEY, 'collapsed')
    server.use(newJobs(1))
    renderApp('/profile')

    const nav = await screen.findByRole('navigation', { name: 'Main' }, WAIT)
    const link = await within(nav).findByRole('link', { name: /^Communities/ }, WAIT)
    await waitFor(() => expect(link).toHaveAccessibleName('Communities 1 new job'), WAIT)
    const bubble = within(link).getByText('1')
    expect(bubble).toHaveClass('absolute')
  }, SLOW)

  it('puts the bubble and the count in the menu button on narrow screens', async () => {
    setViewport(390)
    server.use(newJobs(5))
    renderApp('/profile')

    const button = await screen.findByRole('button', { name: 'Open navigation, 5 new jobs in communities' }, WAIT)
    expect(within(button).getByText('5')).toHaveAttribute('aria-hidden', 'true')

    await userEvent.click(button)
    const nav = await screen.findByRole('navigation', { name: 'Main' })
    expect(button).toHaveAccessibleName('Close navigation')
    await waitFor(
      () => expect(within(nav).getByRole('link', { name: /^Communities/ })).toHaveAccessibleName('Communities 5 new jobs'),
      WAIT,
    )
  }, SLOW)

  it('shows no bubble and no error when there are none', async () => {
    setViewport(1440)
    server.use(newJobs(0))
    renderApp('/profile')

    const nav = await screen.findByRole('navigation', { name: 'Main' }, WAIT)
    const link = await within(nav).findByRole('link', { name: 'Communities' }, WAIT)
    expect(link.querySelector('.bg-primary')).toBeNull()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  }, SLOW)

  it('shows 99+ for more than 99 new jobs', async () => {
    setViewport(1440)
    server.use(newJobs(120))
    renderApp('/profile')

    const nav = await screen.findByRole('navigation', { name: 'Main' }, WAIT)
    const link = await within(nav).findByRole('link', { name: /^Communities/ }, WAIT)
    await waitFor(() => expect(within(link).getByText('99+')).toBeInTheDocument(), WAIT)
    expect(link).toHaveAccessibleName('Communities 120 new jobs')
  }, SLOW)

  it('shows no bubble and no error when the count request fails', async () => {
    setViewport(1440)
    server.use(
      http.get('*/api/communities/new-jobs', () =>
        HttpResponse.json({ success: false, error: { code: 'FORBIDDEN', message: 'Nope' } }, { status: 403 }),
      ),
    )
    renderApp('/profile')

    const nav = await screen.findByRole('navigation', { name: 'Main' }, WAIT)
    const link = await within(nav).findByRole('link', { name: 'Communities' }, WAIT)
    await waitFor(() => expect(link.querySelector('.bg-primary')).toBeNull())
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  }, SLOW)
})

describe('the communities list', () => {
  function listAnswers(communities: Community[]) {
    return http.get('*/api/communities', () =>
      HttpResponse.json({ success: true, data: { communities, pendingRequests: [] } }),
    )
  }

  it('orders by latest activity, puts communities without jobs last by name, and shows each row in full', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    // Local times, so the test holds in any time zone.
    vi.setSystemTime(new Date(2026, 11, 22, 12))
    try {
      const today = new Date(2026, 11, 22, 10, 42).toISOString()
      const yesterday = new Date(2026, 11, 21, 23, 30).toISOString()
      const older = new Date(2026, 11, 12, 10).toISOString()
      const gamma = makeCommunity({
        id: 'c1'.repeat(12),
        name: 'Gamma',
        memberCount: 128,
        pendingCount: 2,
        role: 'ADMIN',
        jobsSeenAt: '2026-12-20T00:00:00.000Z',
        latestJob: { title: 'Backend Engineer', company: 'Acme', sharedAt: today },
      })
      const beta = makeCommunity({
        id: 'c2'.repeat(12),
        name: 'Beta',
        memberCount: 34,
        role: 'MEMBER',
        latestJob: { title: 'React Intern', company: 'Northwind', sharedAt: yesterday },
      })
      const delta = makeCommunity({
        id: 'c3'.repeat(12),
        name: 'Delta',
        role: 'MODERATOR',
        latestJob: { title: 'Data Analyst', company: 'Contoso', sharedAt: older },
      })
      const zeta = makeCommunity({ id: 'c4'.repeat(12), name: 'Zeta', latestJob: null })
      const alpha = makeCommunity({ id: 'c5'.repeat(12), name: 'Alpha', latestJob: null })
      server.use(
        listAnswers([delta, zeta, alpha, beta, gamma]),
        newJobs(5, [
          { id: gamma.id, count: 4 },
          { id: beta.id, count: 1 },
        ]),
      )
      renderApp('/communities')

      const list = await screen.findByRole('list', { name: 'Your communities' }, WAIT)
      const rows = within(list).getAllByRole('listitem')
      expect(rows.map((row) => within(row).getByRole('heading', { level: 2 }).textContent)).toEqual([
        'Gamma',
        'Beta',
        'Delta',
        'Alpha',
        'Zeta',
      ])

      const gammaRow = rows[0]!
      expect(gammaRow).toHaveTextContent('Backend Engineer at Acme')
      expect(gammaRow).toHaveTextContent('128 members · Admin · 2 waiting to join')
      const gammaTime = within(gammaRow).getByText('10:42')
      expect(gammaTime).toHaveClass('text-primary')
      expect(within(gammaRow).getByText('4')).toHaveAttribute('aria-hidden', 'true')
      expect(within(gammaRow).getByText('4 new jobs')).toHaveClass('sr-only')

      const betaRow = rows[1]!
      expect(betaRow).toHaveTextContent('React Intern at Northwind')
      expect(within(betaRow).getByText('Yesterday')).toHaveClass('text-primary')

      const deltaRow = rows[2]!
      expect(deltaRow).toHaveTextContent('Data Analyst at Contoso')
      expect(within(deltaRow).getByText('12 Dec')).toHaveClass('text-muted-foreground')

      expect(rows[3]).toHaveTextContent('No jobs yet')
    } finally {
      vi.useRealTimers()
    }
  }, SLOW)
})

describe('marking a community’s jobs as seen', () => {
  const SEEN = '2026-12-20T00:00:00.000Z'
  const NEWEST = '2026-12-22T11:00:00.000Z'
  const OLDER = '2026-12-22T10:00:00.000Z'

  function communityJobs() {
    const fresh = makeJob({
      id: 'a1'.repeat(12),
      title: 'Fresh role',
      company: 'Acme',
      visibility: 'COMMUNITY',
      communities: [{ id: COMMUNITY_ID, name: 'Batch 2027' }],
      sharedAt: NEWEST,
      isOwner: false,
    })
    const older = makeJob({
      id: 'a2'.repeat(12),
      title: 'Older role',
      company: 'Contoso',
      visibility: 'COMMUNITY',
      communities: [{ id: COMMUNITY_ID, name: 'Batch 2027' }],
      sharedAt: OLDER,
      isOwner: false,
    })
    return [fresh, older]
  }

  function renderStrictApp(path: string) {
    const queryClient = createAppQueryClient()
    const router = createMemoryRouter(routes, { initialEntries: [path] })
    const view = render(
      <StrictMode>
        <ThemeProvider>
          <QueryClientProvider client={queryClient}>
            <AuthProvider>
              <RouterProvider router={router} />
            </AuthProvider>
            <Toaster />
          </QueryClientProvider>
        </ThemeProvider>
      </StrictMode>,
    )
    return { ...view, router, queryClient }
  }

  function openCommunity(
    options: {
      seenAt?: string
      role?: Community['role']
      jobs?: ReturnType<typeof makeJob>[]
      path?: string
      setup?: (fake: ReturnType<typeof fakeCommunityServer>) => void
    } = {},
  ) {
    const team = [makeMember('m-asha', 'Asha', 'ADMIN', true)]
    const fake = fakeCommunityServer({
      community: makeCommunity({ role: options.role ?? 'ADMIN', jobsSeenAt: options.seenAt ?? SEEN }),
      members: team,
      jobs: options.jobs ?? communityJobs(),
    })
    server.use(...fake.handlers)
    options.setup?.(fake)
    return { fake, ...renderStrictApp(options.path ?? COMMUNITY_PATH) }
  }

  it('posts the newest sharedAt once under StrictMode, clears the count, and keeps the New tags', async () => {
    const { fake } = openCommunity()
    await screen.findByRole('heading', { level: 1, name: 'Batch 2027' }, WAIT)
    const jobs = await screen.findByRole('list', { name: 'Jobs' }, WAIT)

    await waitFor(
      () => expect(fake.writes.filter((write) => write.call === 'POST /jobs/seen')).toHaveLength(1),
      WAIT,
    )
    expect(fake.writes.find((write) => write.call === 'POST /jobs/seen')?.body).toEqual({ upTo: NEWEST })

    const freshRow = within(jobs).getAllByRole('listitem')[0]!
    expect(within(freshRow).getByText('New')).toBeInTheDocument()

    // The count in the shell goes away, while the New tag stays until the tab is left.
    await waitFor(
      () => expect(screen.getByRole('link', { name: 'Communities' })).toBeInTheDocument(),
      WAIT,
    )
    expect(within(freshRow).getByText('New')).toBeInTheDocument()
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(fake.writes.filter((write) => write.call === 'POST /jobs/seen')).toHaveLength(1)
  }, SLOW)

  it('does not post on a search or on page 2', async () => {
    const search = openCommunity({ path: `${COMMUNITY_PATH}?q=Fresh` })
    await search.findByRole('list', { name: 'Jobs' }, WAIT)
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(search.fake.writes.filter((write) => write.call === 'POST /jobs/seen')).toEqual([])
    search.unmount()

    const paged = openCommunity({ path: `${COMMUNITY_PATH}?page=2` })
    await screen.findByRole('list', { name: 'Jobs' }, WAIT)
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(paged.fake.writes.filter((write) => write.call === 'POST /jobs/seen')).toEqual([])
  }, SLOW)

  it('never puts New on the person’s own jobs or on jobs without a share time', async () => {
    const own = makeJob({
      id: 'b1'.repeat(12),
      title: 'My own role',
      visibility: 'COMMUNITY',
      communities: [{ id: COMMUNITY_ID, name: 'Batch 2027' }],
      sharedAt: NEWEST,
      isOwner: true,
    })
    const old = makeJob({
      id: 'b2'.repeat(12),
      title: 'Old role',
      visibility: 'COMMUNITY',
      communities: [{ id: COMMUNITY_ID, name: 'Batch 2027' }],
      sharedAt: null,
      isOwner: false,
    })
    const { fake } = openCommunity({ jobs: [own, old] })
    const jobs = await screen.findByRole('list', { name: 'Jobs' }, WAIT)
    await waitFor(() => expect(fake.writes.some((write) => write.call === 'POST /jobs/seen')).toBe(true), WAIT)

    const rows = within(jobs).getAllByRole('listitem')
    expect(within(rows[0]!).queryByText('New')).not.toBeInTheDocument()
    expect(within(rows[1]!).queryByText('New')).not.toBeInTheDocument()
  }, SLOW)

  it('shows no error and does not loop when marking fails, and tries again at the next refresh', async () => {
    let attempts = 0
    const { fake, queryClient } = openCommunity({
      setup: () => {
        server.use(
          http.post('*/api/communities/:id/jobs/seen', () => {
            attempts += 1
            return HttpResponse.json(
              { success: false, error: { code: 'INTERNAL_SERVER_ERROR', message: 'Something went wrong' } },
              { status: 500 },
            )
          }, { once: true }),
        )
      },
    })
    const jobs = await screen.findByRole('list', { name: 'Jobs' }, WAIT)
    await waitFor(() => expect(attempts).toBe(1), WAIT)
    const freshRow = within(jobs).getAllByRole('listitem')[0]!
    expect(within(freshRow).getByText('New')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    await new Promise((resolve) => setTimeout(resolve, 150))
    expect(attempts).toBe(1)

    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: ['jobs', 'community', COMMUNITY_ID] })
    })
    await waitFor(
      () => expect(fake.writes.filter((write) => write.call === 'POST /jobs/seen')).toHaveLength(1),
      WAIT,
    )
    expect(within(freshRow).getByText('New')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  }, SLOW)
})
