import { render, screen } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createAppQueryClient } from '@/app/app-query-client'
import { routes } from '@/app/routes'
import { ThemeProvider } from '@/app/theme-provider'
import { rememberInvite } from '@/features/communities/pending-invite'
import { NOTHING_USABLE_SHARED } from '@/features/extraction/extraction-copy'
import { forgetSharedLink, pendingSharedLink, rememberSharedLink } from '@/features/extraction/pending-share'
import { AuthProvider } from '@/features/auth/auth-provider'
import { fakeAiKeyServer, makeAiKey } from '@/test/ai-key-handlers'
import { LOAD_WAIT, openAddJob, startClock, waitUntil } from '@/test/add-job-helpers'
import { meSignedIn, meSignedOut } from '@/test/auth-handlers'
import { fakeInvite, INVITE_CODE } from '@/test/communities-handlers'
import { trackerEmpty } from '@/test/tracker-handlers'
import { PAGE_URL } from '@/test/extraction-handlers'
import { server } from '@/test/msw-server'
import { renderApp } from '@/test/render'

vi.setConfig({ testTimeout: 20_000 })

const LINKEDIN = 'https://www.linkedin.com/jobs/view/123?x=1&y=2'
const SHARE_PATH = `/share?text=${encodeURIComponent(`Check out this job at Acme: ${LINKEDIN}.`)}&title=${encodeURIComponent('Backend Engineer')}`

afterEach(() => {
  window.sessionStorage.clear()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

function clearAllPending() {
  window.sessionStorage.removeItem('jobvault.pending-invite')
  window.sessionStorage.removeItem('jobvault.pending-invite-order')
  forgetSharedLink()
}

describe('the share target page', () => {
  it('sends a signed-in share to the Add job page with the link filled in, without starting extraction', async () => {
    const user = startClock()
    const { fake, router } = openAddJob(SHARE_PATH)

    const field = await screen.findByLabelText('Link to the job posting', undefined, LOAD_WAIT)
    expect(field).toHaveValue(LINKEDIN)
    expect(router.state.location.pathname).toBe('/jobs/new')
    expect(new URLSearchParams(router.state.location.search).get('link')).toBe(LINKEDIN)
    expect(fake.submitted).toEqual([])
    expect(screen.queryByText(NOTHING_USABLE_SHARED)).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Read the posting' }))
    await waitUntil(() => expect(fake.submitted).toEqual([LINKEDIN]))
  })

  it('says nothing usable was shared on /jobs/new, announces it, and shows nothing on ordinary visits', async () => {
    startClock()
    const shared = openAddJob('/share?text=hello%20there')
    const message = await screen.findByText(NOTHING_USABLE_SHARED, undefined, LOAD_WAIT)
    expect(message.closest('[role="status"]')).not.toBeNull()
    shared.unmount()

    openAddJob('/jobs/new')
    await screen.findByLabelText('Link to the job posting', undefined, LOAD_WAIT)
    expect(screen.queryByText(NOTHING_USABLE_SHARED)).not.toBeInTheDocument()
  })

  it('keeps a shared link while signed out, opens it once after sign-in, and does not reopen it', async () => {
    server.use(meSignedOut())
    const before = renderApp(SHARE_PATH)
    await screen.findByRole('heading', { level: 1, name: 'Sign in to JobVault' }, LOAD_WAIT)
    expect(pendingSharedLink()).toBe(LINKEDIN)
    before.unmount()

    const afterSignIn = openAddJob('/')
    expect(await screen.findByLabelText('Link to the job posting', undefined, LOAD_WAIT)).toHaveValue(LINKEDIN)
    expect(afterSignIn.router.state.location.pathname).toBe('/jobs/new')
    expect(new URLSearchParams(afterSignIn.router.state.location.search).get('link')).toBe(LINKEDIN)
    expect(pendingSharedLink()).toBeNull()
    expect(afterSignIn.fake.submitted).toEqual([])
    afterSignIn.unmount()

    // The next visit to the home page is the tracker, not the old shared link again.
    server.use(trackerEmpty())
    const later = renderApp('/')
    expect(await screen.findByRole('heading', { level: 1, name: 'Tracker' }, LOAD_WAIT)).toBeInTheDocument()
    expect(later.router.state.location.pathname).toBe('/tracker')
  })

  it('remembers a link opened on /jobs/new while signed out', async () => {
    server.use(meSignedOut())
    const before = renderApp(`/jobs/new?link=${encodeURIComponent(PAGE_URL)}`)
    await screen.findByRole('heading', { level: 1, name: 'Sign in to JobVault' }, LOAD_WAIT)
    expect(pendingSharedLink()).toBe(PAGE_URL)
    before.unmount()

    const { router } = openAddJob('/')
    expect(await screen.findByLabelText('Link to the job posting', undefined, LOAD_WAIT)).toHaveValue(PAGE_URL)
    expect(router.state.location.pathname).toBe('/jobs/new')
  })

  it('ignores bad stored links, never stores a path, and forgets cleanly', () => {
    rememberSharedLink('javascript:alert(1)')
    rememberSharedLink('//evil.example/share')
    expect(pendingSharedLink()).toBeNull()
    expect(window.sessionStorage).toHaveLength(0)

    rememberSharedLink(LINKEDIN)
    expect(pendingSharedLink()).toBe(LINKEDIN)
    window.sessionStorage.setItem('jobvault.pending-share-link', '//evil.example')
    expect(pendingSharedLink()).toBeNull()
    forgetSharedLink()
    expect(window.sessionStorage).toHaveLength(0)
  })

  it('opens a kept link exactly once under StrictMode', async () => {
    rememberSharedLink(LINKEDIN)
    server.use(meSignedIn(), ...fakeAiKeyServer(makeAiKey()).handlers)
    const queryClient = createAppQueryClient()
    const router = createMemoryRouter(routes, { initialEntries: ['/'] })
    render(
      <StrictMode>
        <ThemeProvider>
          <QueryClientProvider client={queryClient}>
            <AuthProvider>
              <RouterProvider router={router} />
            </AuthProvider>
          </QueryClientProvider>
        </ThemeProvider>
      </StrictMode>,
    )

    expect(await screen.findByLabelText('Link to the job posting', undefined, LOAD_WAIT)).toHaveValue(LINKEDIN)
    expect(router.state.location.pathname).toBe('/jobs/new')
    expect(new URLSearchParams(router.state.location.search).get('link')).toBe(LINKEDIN)
    expect(pendingSharedLink()).toBeNull()
    expect(window.sessionStorage).toHaveLength(0)
  })

  it('opens the most recent pending invite or shared link after sign-in', async () => {
    rememberInvite(`/invite/${INVITE_CODE}`)
    rememberSharedLink(LINKEDIN)
    const share = openAddJob('/')
    expect(await screen.findByLabelText('Link to the job posting', undefined, LOAD_WAIT)).toHaveValue(LINKEDIN)
    expect(share.router.state.location.pathname).toBe('/jobs/new')
    share.unmount()
    expect(window.sessionStorage).toHaveLength(0)

    clearAllPending()
    rememberSharedLink(LINKEDIN)
    rememberInvite(`/invite/${INVITE_CODE}`)
    server.use(meSignedIn(), ...fakeInvite('ACTIVE').handlers)
    const { router } = renderApp('/')
    expect(await screen.findByRole('link', { name: 'Open the community' }, LOAD_WAIT)).toHaveAttribute('href', expect.stringContaining('/communities/'))
    expect(router.state.location.pathname).toBe(`/invite/${INVITE_CODE}`)
    expect(window.sessionStorage).toHaveLength(0)
  })
})
