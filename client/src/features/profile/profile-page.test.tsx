import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it } from 'vitest'
import { SOURCE_NOTE } from '@/features/profile/profile-copy'
import { meServerError, meSignedIn, meSignedOut, testUser } from '@/test/auth-handlers'
import { setViewport } from '@/test/browser-stubs'
import { dashboardOk } from '@/test/dashboard-handlers'
import { server } from '@/test/msw-server'
import { renderApp } from '@/test/render'

const profileHeading = () => screen.findByRole('heading', { level: 1, name: 'Profile' })

beforeEach(() => {
  server.use(dashboardOk())
})

describe('the profile page', () => {
  it('shows the name, email, member-since date and where they come from', async () => {
    server.use(meSignedIn())
    renderApp('/profile')

    await profileHeading()
    expect(screen.getByRole('heading', { level: 2, name: 'Jane Doe' })).toBeInTheDocument()
    expect(screen.getByRole('main')).toHaveTextContent('jane@example.com')
    expect(screen.getByText('Member since 15 Dec 2026')).toBeInTheDocument()
    expect(screen.getByText(SOURCE_NOTE)).toBeInTheDocument()
    expect(document.title).toBe('Profile – JobVault')
  })

  it('has nothing to edit in the account itself', async () => {
    server.use(meSignedIn())
    renderApp('/profile')

    const heading = await profileHeading()
    const main = screen.getByRole('main')
    const account = screen.getByRole('region', { name: 'Jane Doe' })
    expect(main).toContainElement(heading)
    expect(within(account).queryByRole('button')).not.toBeInTheDocument()
    expect(within(account).queryByRole('textbox')).not.toBeInTheDocument()
  })

  it('shows initials, and no picture request, for an account without a picture', async () => {
    server.use(meSignedIn({ ...testUser, profilePicture: null }))
    renderApp('/profile')

    await profileHeading()
    expect(within(screen.getByRole('main')).getByText('JD')).toBeInTheDocument()
    expect(document.querySelector('img')).toBeNull()
  })

  it('renders hostile text as text', async () => {
    server.use(meSignedIn({ ...testUser, name: '<img src=x onerror=alert(1)> <b>Bob</b>', email: '"><script>alert(1)</script>@example.com' }))
    renderApp('/profile')

    await profileHeading()
    const main = screen.getByRole('main')
    expect(within(main).getByRole('heading', { level: 2, name: /Bob/ })).toHaveTextContent('<img src=x onerror=alert(1)> <b>Bob</b>')
    expect(main).toHaveTextContent('"><script>alert(1)</script>@example.com')
    expect(main.querySelector('img, b, script')).toBeNull()
  })

  it('leaves out the member-since tab for a date it cannot read', async () => {
    server.use(meSignedIn({ ...testUser, createdAt: 'not a date' }))
    renderApp('/profile')

    await profileHeading()
    expect(screen.queryByText(/Member since/)).not.toBeInTheDocument()
  })
})

describe('reaching the profile page', () => {
  it('opens from the user menu', async () => {
    setViewport(1440)
    server.use(meSignedIn())
    const { router } = renderApp('/')
    await screen.findByRole('heading', { level: 1, name: 'Dashboard' })

    await userEvent.click(screen.getByRole('button', { name: /Jane Doe/ }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Profile' }))

    expect(await profileHeading()).toHaveFocus()
    expect(router.state.location.pathname).toBe('/profile')
  })

  it('gives focus back to the menu button when Profile is chosen on the profile page itself', async () => {
    setViewport(1440)
    server.use(meSignedIn())
    renderApp('/profile')
    await profileHeading()

    const menuButton = screen.getByRole('button', { name: /Jane Doe/ })
    await userEvent.click(menuButton)
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Profile' }))

    await waitFor(() => expect(menuButton).toHaveFocus())
  })

  it('closes the drawer on a narrow screen when the menu inside it opens the profile', async () => {
    setViewport(390)
    server.use(meSignedIn())
    renderApp('/')
    await screen.findByRole('heading', { level: 1, name: 'Dashboard' })

    await userEvent.click(screen.getByRole('button', { name: 'Open navigation' }))
    const drawer = await screen.findByRole('dialog', { name: 'Navigation' })
    await userEvent.click(within(drawer).getByRole('button', { name: /Jane Doe/ }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Profile' }))

    const heading = await profileHeading()
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Navigation' })).not.toBeInTheDocument())
    // Radix gives focus back to the menu button a moment after the drawer closes; the page heading must keep it.
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(heading).toHaveFocus()
  })

  it('keeps focus on the new page heading after a navigation link in the drawer too', async () => {
    setViewport(390)
    server.use(meSignedIn())
    renderApp('/profile')
    await profileHeading()

    await userEvent.click(screen.getByRole('button', { name: 'Open navigation' }))
    const drawer = await screen.findByRole('dialog', { name: 'Navigation' })
    await userEvent.click(within(drawer).getByRole('link', { name: 'Dashboard' }))

    const heading = await screen.findByRole('heading', { level: 1, name: 'Dashboard' })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Navigation' })).not.toBeInTheDocument())
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(heading).toHaveFocus()
  })

  it('gives focus back to the menu button when the drawer is closed without leaving the page', async () => {
    setViewport(390)
    server.use(meSignedIn())
    renderApp('/profile')
    await profileHeading()

    const opener = screen.getByRole('button', { name: 'Open navigation' })
    await userEvent.click(opener)
    await screen.findByRole('dialog', { name: 'Navigation' })
    await userEvent.keyboard('{Escape}')

    await waitFor(() => expect(opener).toHaveFocus())
  })

  it('is not in the main navigation', async () => {
    setViewport(1440)
    server.use(meSignedIn())
    renderApp('/profile')
    await profileHeading()

    expect(within(screen.getByRole('navigation', { name: 'Main' })).queryByRole('link', { name: 'Profile' })).not.toBeInTheDocument()
  })
})

describe('the profile page when the session is not usable', () => {
  it('sends a signed-out visitor to sign in', async () => {
    server.use(meSignedOut())
    renderApp('/profile')

    expect(await screen.findByRole('heading', { level: 1, name: 'Sign in to JobVault' })).toBeInTheDocument()
  })

  it('shows the session error screen, not the page, when the check fails', async () => {
    server.use(meServerError())
    renderApp('/profile')

    expect(await screen.findByRole('heading', { name: 'We couldn’t check your session' }, { timeout: 8000 })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { level: 1, name: 'Profile' })).not.toBeInTheDocument()
  })

  it('shows the same error screen for a user of the wrong shape, instead of crashing', async () => {
    server.use(http.get('*/api/auth/me', () => HttpResponse.json({ success: true, data: { user: { id: '1', name: 42 } } })))
    renderApp('/profile')

    expect(await screen.findByRole('heading', { name: 'We couldn’t check your session' }, { timeout: 8000 })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { level: 1, name: 'Profile' })).not.toBeInTheDocument()
  })
})
