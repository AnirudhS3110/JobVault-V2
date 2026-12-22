import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it } from 'vitest'
import { SOURCE_NOTE } from '@/features/profile/profile-copy'
import { THEME_STORAGE_KEY } from '@/lib/theme'
import { meServerError, meSignedIn, meSignedOut, testUser } from '@/test/auth-handlers'
import { setViewport } from '@/test/browser-stubs'
import { fakeContactsServer } from '@/test/contacts-handlers'
import { trackerEmpty } from '@/test/tracker-handlers'
import { server } from '@/test/msw-server'
import { renderApp } from '@/test/render'

const profileHeading = () => screen.findByRole('heading', { level: 1, name: 'Profile' })

beforeEach(() => {
  server.use(trackerEmpty())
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
    await screen.findByRole('heading', { level: 1, name: 'Tracker' })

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

  it('opens the profile from the phone button and closes an open menu without taking focus from the heading', async () => {
    setViewport(390)
    server.use(meSignedIn())
    const { router } = renderApp('/')
    await screen.findByRole('heading', { level: 1, name: 'Tracker' })

    await userEvent.click(screen.getByRole('button', { name: 'Open menu' }))
    await screen.findByRole('navigation', { name: 'More pages' })
    await userEvent.click(screen.getByRole('link', { name: 'Profile' }))

    const heading = await profileHeading()
    expect(router.state.location.pathname).toBe('/profile')
    await waitFor(() => expect(screen.queryByRole('navigation', { name: 'More pages' })).not.toBeInTheDocument())
    // A changed route leaves focus on the heading; nothing pulls it back to the menu.
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(heading).toHaveFocus()
  })

  it('keeps focus on the new page heading after a navigation link in the phone menu', async () => {
    setViewport(390)
    server.use(meSignedIn(), ...fakeContactsServer([]).handlers)
    renderApp('/profile')
    await profileHeading()

    await userEvent.click(screen.getByRole('button', { name: 'Open menu' }))
    const nav = await screen.findByRole('navigation', { name: 'More pages' })
    await userEvent.click(within(nav).getByRole('link', { name: 'HR contacts' }))

    const heading = await screen.findByRole('heading', { level: 1, name: 'HR contacts' })
    await waitFor(() => expect(screen.queryByRole('navigation', { name: 'More pages' })).not.toBeInTheDocument())
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(heading).toHaveFocus()
  })

  it('gives focus back to the menu button when the phone menu is closed with Escape', async () => {
    setViewport(390)
    server.use(meSignedIn())
    renderApp('/profile')
    await profileHeading()

    await userEvent.click(screen.getByRole('button', { name: 'Open menu' }))
    const nav = await screen.findByRole('navigation', { name: 'More pages' })
    within(nav).getByRole('link', { name: 'HR contacts' }).focus()
    await userEvent.keyboard('{Escape}')

    await waitFor(() => expect(screen.queryByRole('navigation', { name: 'More pages' })).not.toBeInTheDocument())
    expect(screen.getByRole('button', { name: 'Open menu' })).toHaveFocus()
  })

  it('is not in the main navigation', async () => {
    setViewport(1440)
    server.use(meSignedIn())
    renderApp('/profile')
    await profileHeading()

    expect(within(screen.getByRole('navigation', { name: 'Main' })).queryByRole('link', { name: 'Profile' })).not.toBeInTheDocument()
  })
})

describe('app settings', () => {
  it('sits after the account card and offers the three themes as radios', async () => {
    server.use(meSignedIn())
    renderApp('/profile')
    await profileHeading()

    const account = screen.getByRole('region', { name: 'Jane Doe' })
    const settings = screen.getByRole('region', { name: 'App settings' })
    expect(account.compareDocumentPosition(settings) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const group = within(settings).getByRole('group', { name: 'Theme' })
    expect(within(group).getAllByRole('radio').map((radio) => radio.getAttribute('value'))).toEqual(['light', 'dark', 'system'])
    expect(within(group).getByRole('radio', { name: 'System' })).toBeChecked()
  })

  it('changes the theme from the radios and remembers it', async () => {
    server.use(meSignedIn())
    renderApp('/profile')
    await profileHeading()

    await userEvent.click(screen.getByRole('radio', { name: 'Dark' }))
    expect(document.documentElement).toHaveClass('dark')
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark')

    await userEvent.click(screen.getByRole('radio', { name: 'Light' }))
    expect(document.documentElement).not.toHaveClass('dark')
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('light')
  })

  it('signs out from the profile page and returns to sign in', async () => {
    server.use(
      meSignedIn(),
      http.post('*/api/auth/logout', () => HttpResponse.json({ success: true, data: { loggedOut: true } })),
    )
    const { router } = renderApp('/profile')
    await profileHeading()

    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }))

    expect(await screen.findByRole('heading', { level: 1, name: 'Sign in to JobVault' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/login')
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
