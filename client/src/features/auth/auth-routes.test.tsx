import { MutationObserver } from '@tanstack/react-query'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay, http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it } from 'vitest'
import { authKeys } from '@/features/auth/auth-api'
import { apiGet, apiPost } from '@/services/api-client'
import { meServerError, meSignedIn, meSignedOut, testUser, unauthorizedEnvelope } from '@/test/auth-handlers'
import { trackerEmpty } from '@/test/tracker-handlers'
import { server } from '@/test/msw-server'
import { renderApp } from '@/test/render'

const loginHeading = () => screen.findByRole('heading', { level: 1, name: 'Sign in to JobVault' })
const trackerHeading = () => screen.findByRole('heading', { level: 1, name: 'Tracker' })

// The signed-in landing page is the tracker, which asks for its records (unhandled requests fail the test).
beforeEach(() => {
  server.use(trackerEmpty())
})

// Sign out lives in the user menu (docs/DECISIONS.md section O): open it, then pick the item.
const openUserMenu = () => userEvent.click(screen.getByRole('button', { name: /Jane Doe/ }))
const signOutItem = (name: string | RegExp = 'Sign out') => screen.findByRole('menuitem', { name })

describe('route guards', () => {
  it('sends a signed-out visitor from / to /login', async () => {
    server.use(meSignedOut())
    const { router } = renderApp('/')

    expect(await loginHeading()).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/login')
  })

  it('shows the protected home page, with the user, when there is a session', async () => {
    server.use(meSignedIn())
    const { router } = renderApp('/')

    expect(await trackerHeading()).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/tracker')
    expect(screen.getByText('Jane Doe')).toBeInTheDocument()
  })

  it('sends a signed-in user from /login to the tracker', async () => {
    server.use(meSignedIn())
    const { router } = renderApp('/login')

    expect(await trackerHeading()).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/tracker')
  })

  it('shows a loading message, and neither page, until the session answer arrives', async () => {
    server.use(
      http.get('*/api/auth/me', async () => {
        await delay(50)
        return HttpResponse.json({ success: false, error: { code: 'UNAUTHORIZED', message: 'x' } }, { status: 401 })
      }),
    )
    renderApp('/login')

    expect(screen.getByRole('status')).toHaveTextContent('Checking your session')
    expect(screen.queryByRole('heading', { name: 'Sign in to JobVault' })).not.toBeInTheDocument()
    expect(await loginHeading()).toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('keeps the not-found page public, in the visitor frame without the navigation', async () => {
    server.use(meSignedOut())
    const { router } = renderApp('/no/such/page')

    expect(await screen.findByRole('heading', { level: 1, name: 'Page not found' })).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument())
    expect(router.state.location.pathname).toBe('/no/such/page')
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
  })

  it('shows the session again after a reload (a fresh app with the same cookie-backed answer)', async () => {
    server.use(meSignedIn())
    const first = renderApp('/')
    expect(await trackerHeading()).toBeInTheDocument()
    first.unmount()

    renderApp('/')

    expect(await trackerHeading()).toBeInTheDocument()
    expect(screen.getByText('Jane Doe')).toBeInTheDocument()
  })
})

// The production retry policy applies (two retries, 1 s then 2 s apart), so the error screen appears
// after about 3 seconds. The timeouts below wait for that instead of changing the policy.
const GIVE_UP_WAIT = { timeout: 6000 }
const SLOW_TEST_TIMEOUT = 15_000

describe('session check failures', () => {
  it('shows an error screen, not /login, when the server answers 500', async () => {
    server.use(meServerError())
    const { router } = renderApp('/')

    expect(await screen.findByRole('heading', { name: 'We couldn’t check your session' }, GIVE_UP_WAIT)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/')
  }, SLOW_TEST_TIMEOUT)

  it('shows the same error screen when the network is down, on /login too', async () => {
    server.use(http.get('*/api/auth/me', () => HttpResponse.error()))
    renderApp('/login')

    expect(await screen.findByRole('heading', { name: 'We couldn’t check your session' }, GIVE_UP_WAIT)).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Continue with Google' })).not.toBeInTheDocument()
  }, SLOW_TEST_TIMEOUT)

  it('recovers when the user tries again and the server is back', async () => {
    let failing = true
    server.use(
      http.get('*/api/auth/me', () =>
        failing
          ? HttpResponse.json({ success: false, error: { code: 'INTERNAL_SERVER_ERROR', message: 'x' } }, { status: 500 })
          : HttpResponse.json({ success: true, data: { user: testUser } }),
      ),
    )
    renderApp('/')
    const retry = await screen.findByRole('button', { name: 'Try again' }, GIVE_UP_WAIT)
    failing = false

    await userEvent.click(retry)

    expect(await trackerHeading()).toBeInTheDocument()
  }, SLOW_TEST_TIMEOUT)
})

describe('login page', () => {
  it('links to the API sign-in endpoint with a plain navigation link', async () => {
    server.use(meSignedOut())
    renderApp('/login')

    const link = await screen.findByRole('link', { name: 'Continue with Google' })
    expect(link).toHaveAttribute('href', '/api/auth/google')
  })

  it('shows no alert on a clean /login', async () => {
    server.use(meSignedOut())
    renderApp('/login')

    await loginHeading()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('shows the sign-in failure for ?error=auth_failed, without claiming a cause', async () => {
    server.use(meSignedOut())
    renderApp('/login?error=auth_failed')

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('We couldn’t sign you in with Google')
    expect(screen.getByRole('link', { name: 'Continue with Google' })).toBeInTheDocument()
  })

  it('ignores any other error value and never echoes it', async () => {
    server.use(meSignedOut())
    renderApp('/login?error=<script>alert(1)</script>')

    await loginHeading()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(document.body.innerHTML).not.toContain('<script>')
  })
})

describe('logout', () => {
  it('posts to the API, clears cached data and returns to /login', async () => {
    let logoutCalls = 0
    server.use(
      meSignedIn(),
      http.post('*/api/auth/logout', () => {
        logoutCalls += 1
        return HttpResponse.json({ success: true, data: { loggedOut: true } })
      }),
    )
    const { router, queryClient } = renderApp('/')
    await trackerHeading()
    queryClient.setQueryData(['jobs', 'mine'], { items: ['private job'] })

    await openUserMenu()
    await userEvent.click(await signOutItem())

    expect(await loginHeading()).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/login')
    expect(logoutCalls).toBe(1)
    expect(queryClient.getQueryData(['jobs', 'mine'])).toBeUndefined()
    expect(queryClient.getQueryData(authKeys.me)).toBeNull()
  })

  it('sends one request even if the menu is opened again while signing out', async () => {
    let logoutCalls = 0
    server.use(
      meSignedIn(),
      http.post('*/api/auth/logout', async () => {
        logoutCalls += 1
        await delay(400)
        return HttpResponse.json({ success: true, data: { loggedOut: true } })
      }),
    )
    renderApp('/')
    await trackerHeading()
    await openUserMenu()
    await userEvent.click(await signOutItem())

    await openUserMenu()
    const pending = await signOutItem('Signing out…')
    expect(pending).toHaveAttribute('aria-disabled', 'true')
    await userEvent.click(pending)

    await loginHeading()
    expect(logoutCalls).toBe(1)
  })

  it('keeps the user signed in and says so when logout fails', async () => {
    server.use(
      meSignedIn(),
      http.post('*/api/auth/logout', () =>
        HttpResponse.json({ success: false, error: { code: 'INTERNAL_SERVER_ERROR', message: 'x' } }, { status: 500 }),
      ),
    )
    const { router } = renderApp('/')
    await trackerHeading()

    await openUserMenu()
    await userEvent.click(await signOutItem())

    expect(await screen.findByText('We couldn’t sign you out. Please try again.')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/tracker')
    await openUserMenu()
    expect(await signOutItem()).not.toHaveAttribute('aria-disabled', 'true')
  })
})

describe('a rejected session in any other call', () => {
  it('signs the user out when a query gets 401 UNAUTHORIZED', async () => {
    server.use(meSignedIn(), http.get('*/api/jobs', () => unauthorizedEnvelope()))
    const { router, queryClient } = renderApp('/')
    await trackerHeading()
    queryClient.setQueryData(['applications', 'list'], { applications: [] })

    await queryClient.fetchQuery({ queryKey: ['jobs', 'explore'], queryFn: () => apiGet('/jobs'), retry: false }).catch(() => undefined)

    expect(await loginHeading()).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/login')
    expect(queryClient.getQueryData(['applications', 'list'])).toBeUndefined()
  })

  it('signs the user out when a mutation gets 401 UNAUTHORIZED', async () => {
    server.use(meSignedIn(), http.post('*/api/applications', () => unauthorizedEnvelope()))
    const { queryClient } = renderApp('/')
    await trackerHeading()

    await new MutationObserver(queryClient, { mutationFn: () => apiPost('/applications', { jobId: 'j1' }) })
      .mutate()
      .catch(() => undefined)

    expect(await loginHeading()).toBeInTheDocument()
  })

  it.each([
    ['403', 403, 'FORBIDDEN'],
    ['404', 404, 'NOT_FOUND'],
    ['500', 500, 'INTERNAL_SERVER_ERROR'],
  ])('keeps the user signed in when another call gets %s', async (_label, status, code) => {
    server.use(
      meSignedIn(),
      http.get('*/api/jobs', () => HttpResponse.json({ success: false, error: { code, message: 'x' } }, { status })),
    )
    const { router, queryClient } = renderApp('/')
    await trackerHeading()

    await queryClient.fetchQuery({ queryKey: ['jobs', 'explore'], queryFn: () => apiGet('/jobs'), retry: false }).catch(() => undefined)

    expect(router.state.location.pathname).toBe('/tracker')
    expect(screen.getByRole('heading', { level: 1, name: 'Tracker' })).toBeInTheDocument()
    expect(queryClient.getQueryData(authKeys.me)).toEqual(testUser)
  })
})

describe('untrusted text', () => {
  it('renders a name that looks like HTML as plain text', async () => {
    const name = '<img src=x onerror=alert(1)> & <b>Jane</b>'
    server.use(meSignedIn({ ...testUser, name }))
    renderApp('/')

    await screen.findByRole('heading', { level: 1 })
    expect(screen.getByText(name)).toBeInTheDocument()
    expect(document.body.querySelector('img, b')).toBeNull()
  })
})
