import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it } from 'vitest'
import { CrashScreen } from '@/components/shared/crash-screen'
import { SIDEBAR_STORAGE_KEY } from '@/lib/sidebar'
import { meSignedIn, meSignedOut } from '@/test/auth-handlers'
import { expectNoAxeViolations } from '@/test/axe'
import { setViewport } from '@/test/browser-stubs'
import { trackerEmpty } from '@/test/tracker-handlers'
import { server } from '@/test/msw-server'
import { renderApp } from '@/test/render'

// axe walks the whole document, which takes a moment in jsdom.
const SLOW = 20_000

beforeEach(() => {
  server.use(trackerEmpty())
})

describe('automated accessibility checks (structure, names, roles, ARIA; not colour contrast)', () => {
  it('finds nothing on the profile page', async () => {
    server.use(meSignedIn())
    renderApp('/profile')
    await screen.findByRole('heading', { level: 1, name: 'Profile' })

    await expectNoAxeViolations()
  }, SLOW)

  it('finds nothing on the tracker, reached from the home address', async () => {
    server.use(meSignedIn())
    renderApp('/')
    await screen.findByRole('heading', { level: 1, name: 'Tracker' })
    await screen.findByRole('heading', { name: 'Nothing in your tracker yet' })

    await expectNoAxeViolations()
  }, SLOW)

  it('finds nothing on the sign-in page', async () => {
    server.use(meSignedOut())
    renderApp('/login')
    await screen.findByRole('heading', { level: 1, name: 'Sign in to JobVault' })

    await expectNoAxeViolations()
  }, SLOW)

  it('finds nothing on the sign-in page showing the failed-sign-in message', async () => {
    server.use(meSignedOut())
    renderApp('/login?error=auth_failed')
    await screen.findByRole('alert')

    await expectNoAxeViolations()
  }, SLOW)

  it('finds nothing on the not-found page', async () => {
    server.use(meSignedIn())
    renderApp('/no/such/page')
    await screen.findByRole('heading', { level: 1, name: 'Page not found' })

    await expectNoAxeViolations()
  }, SLOW)

  it('finds nothing in the open user menu', async () => {
    setViewport(1440)
    server.use(meSignedIn())
    renderApp('/profile')
    await screen.findByRole('heading', { level: 1, name: 'Profile' })

    await userEvent.click(screen.getByRole('button', { name: /Jane Doe/ }))
    await screen.findByRole('menuitem', { name: 'Profile' })

    // The menu is portalled to the end of the body, outside the landmarks, by design.
    await expectNoAxeViolations(document.body, { allowOutsideLandmarks: true })
  }, SLOW)

  it('finds nothing in the folded sidebar', async () => {
    window.localStorage.setItem(SIDEBAR_STORAGE_KEY, 'collapsed')
    setViewport(1440)
    server.use(meSignedIn())
    renderApp('/profile')
    await screen.findByRole('heading', { level: 1, name: 'Profile' })

    await expectNoAxeViolations()
  }, SLOW)

  it('finds nothing in the open phone navigation', async () => {
    setViewport(390)
    server.use(meSignedIn())
    renderApp('/profile')
    await screen.findByRole('heading', { level: 1, name: 'Profile' })

    await userEvent.click(screen.getByRole('button', { name: 'Open menu' }))
    const nav = await screen.findByRole('navigation', { name: 'More pages' })
    expect(within(nav).getByRole('link', { name: 'HR contacts' })).toBeInTheDocument()

    await expectNoAxeViolations()
  }, SLOW)

  it('finds nothing in the crash screen inside a page', async () => {
    const { container } = render(
      <MemoryRouter>
        <main>
          <CrashScreen variant="page" onRetry={() => undefined} />
        </main>
      </MemoryRouter>,
    )

    await expectNoAxeViolations(container)
  }, SLOW)

  it('finds nothing in the full-page crash screen', async () => {
    const { container } = render(<CrashScreen variant="app" onRetry={() => undefined} />)

    await expectNoAxeViolations(container)
  }, SLOW)
})
