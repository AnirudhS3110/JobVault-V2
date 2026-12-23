import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SIDEBAR_STORAGE_KEY } from '@/lib/sidebar'
import { THEME_STORAGE_KEY } from '@/lib/theme'
import { meSignedIn, meSignedOut } from '@/test/auth-handlers'
import { setKeyboardOpen, setViewport } from '@/test/browser-stubs'
import { fakeContactsServer } from '@/test/contacts-handlers'
import { trackerEmpty } from '@/test/tracker-handlers'
import { server } from '@/test/msw-server'
import { renderApp } from '@/test/render'

const PHONE = 390
const TABLET = 820
const DESKTOP = 1440

const trackerHeading = () => screen.findByRole('heading', { level: 1, name: 'Tracker' })
const openMenu = () => screen.getByRole('button', { name: 'Open menu' })
// The tracker has an Add job link of its own, so the round button is looked up among the fixed ones.
const quickActions = () => within(screen.getByRole('complementary', { name: 'Quick actions' }))
const userMenuButton = () => screen.getByRole('button', { name: /Jane Doe/ })

// The signed-in landing page is the tracker, which asks for its records (unhandled requests fail the test).
beforeEach(() => {
  server.use(trackerEmpty())
})

describe('desktop shell', () => {
  it('shows one navigation with Tracker as the current page, and no menu button', async () => {
    setViewport(DESKTOP)
    server.use(meSignedIn())
    renderApp('/')
    await trackerHeading()

    const nav = screen.getByRole('navigation', { name: 'Main' })
    expect(screen.getAllByRole('navigation')).toHaveLength(1)
    expect(within(nav).getByRole('link', { name: 'Tracker' })).toHaveAttribute('aria-current', 'page')
    expect(screen.queryByRole('button', { name: 'Open menu' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Profile' })).not.toBeInTheDocument()
  })

  it('lists only routes that exist', async () => {
    setViewport(DESKTOP)
    server.use(meSignedIn())
    renderApp('/')
    await trackerHeading()

    const links = within(screen.getByRole('navigation', { name: 'Main' })).getAllByRole('link')
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/tracker', '/explore', '/for-you', '/communities', '/contributions', '/pending', '/contacts', '/jobs/new'])
  })

  it('has one main landmark, the skip link, and the user in the menu button', async () => {
    setViewport(DESKTOP)
    server.use(meSignedIn())
    renderApp('/')
    await trackerHeading()

    expect(screen.getAllByRole('main')).toHaveLength(1)
    expect(screen.getByRole('link', { name: 'Skip to main content' })).toHaveAttribute('href', '#main-content')
    expect(userMenuButton()).toHaveTextContent('jane@example.com')
    expect(userMenuButton()).toHaveTextContent('JD')
  })

  it('does not mark Tracker as current on the not-found page, which is still inside the shell', async () => {
    setViewport(DESKTOP)
    server.use(meSignedIn())
    renderApp('/no/such/page')

    expect(await screen.findByRole('heading', { level: 1, name: 'Page not found' })).toBeInTheDocument()
    const trackerLink = within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: 'Tracker' })
    expect(trackerLink).not.toHaveAttribute('aria-current')
  })
})

describe.each([
  ['phone', PHONE],
  ['tablet', TABLET],
])('%s shell (mobile navigation)', (_name, width) => {
  it('has Profile, the bar with the four main pages in order, Add job, and a closed menu', async () => {
    setViewport(width)
    server.use(meSignedIn())
    renderApp('/')
    await trackerHeading()

    const bar = screen.getByRole('navigation', { name: 'Main' })
    expect(screen.getAllByRole('navigation')).toHaveLength(1)
    expect(within(bar).getAllByRole('link').map((link) => link.textContent)).toEqual(['Tracker', 'Explore', 'For you', 'Communities'])
    expect(within(bar).getByRole('link', { name: 'Tracker' })).toHaveAttribute('aria-current', 'page')
    expect(within(bar).getByRole('link', { name: 'Explore' })).not.toHaveAttribute('aria-current')
    expect(quickActions().getByRole('link', { name: 'Add job' })).toHaveAttribute('href', '/jobs/new')
    expect(screen.getByRole('link', { name: 'Profile' })).toHaveAttribute('href', '/profile')
    const menu = openMenu()
    expect(menu).toHaveAttribute('aria-expanded', 'false')
    expect(menu).toHaveAttribute('aria-controls', 'mobile-menu')
  })

  it('opens the two remaining pages directly after the menu button and leaves the bar in place', async () => {
    setViewport(width)
    server.use(meSignedIn())
    renderApp('/')
    await trackerHeading()

    await userEvent.click(openMenu())

    const close = screen.getByRole('button', { name: 'Close menu' })
    expect(close).toHaveAttribute('aria-expanded', 'true')
    const menu = screen.getByRole('navigation', { name: 'More pages' })
    expect(close.nextElementSibling).toBe(menu)
    expect(menu).toHaveAttribute('id', 'mobile-menu')
    const links = within(menu).getAllByRole('link')
    expect(links.map((link) => link.textContent)).toEqual(['My contributions', 'Pending posts', 'HR contacts'])
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/contributions', '/pending', '/contacts'])
    expect(screen.getByRole('navigation', { name: 'Main' })).toBeInTheDocument()
  })

  it('closes with the X button and goes back to the open name', async () => {
    setViewport(width)
    server.use(meSignedIn())
    renderApp('/')
    await trackerHeading()
    await userEvent.click(openMenu())
    await screen.findByRole('navigation', { name: 'More pages' })

    await userEvent.click(screen.getByRole('button', { name: 'Close menu' }))

    expect(screen.queryByRole('navigation', { name: 'More pages' })).not.toBeInTheDocument()
    expect(openMenu()).toHaveAttribute('aria-expanded', 'false')
  })

  it('closes on Escape and gives focus back to the menu button', async () => {
    setViewport(width)
    server.use(meSignedIn())
    renderApp('/')
    await trackerHeading()
    await userEvent.click(openMenu())
    const nav = await screen.findByRole('navigation', { name: 'More pages' })
    within(nav).getByRole('link', { name: 'HR contacts' }).focus()

    await userEvent.keyboard('{Escape}')

    await waitFor(() => expect(screen.queryByRole('navigation', { name: 'More pages' })).not.toBeInTheDocument())
    expect(openMenu()).toHaveFocus()
  })

  it('closes after following a menu link and leaves focus on the new page heading', async () => {
    setViewport(width)
    server.use(meSignedIn(), ...fakeContactsServer([]).handlers)
    const { router } = renderApp('/')
    await trackerHeading()
    await userEvent.click(openMenu())
    const menu = await screen.findByRole('navigation', { name: 'More pages' })

    await userEvent.click(within(menu).getByRole('link', { name: 'HR contacts' }))

    const heading = await screen.findByRole('heading', { level: 1, name: 'HR contacts' })
    expect(router.state.location.pathname).toBe('/contacts')
    await waitFor(() => expect(screen.queryByRole('navigation', { name: 'More pages' })).not.toBeInTheDocument())
    // Nothing may pull focus back to the menu button after the route change has focused the heading.
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(heading).toHaveFocus()
  })

  it('closes after choosing the current page and gives focus back to the menu button', async () => {
    setViewport(width)
    server.use(meSignedIn(), ...fakeContactsServer([]).handlers)
    const { router } = renderApp('/contacts')
    await screen.findByRole('heading', { level: 1, name: 'HR contacts' })
    await userEvent.click(openMenu())
    const link = within(await screen.findByRole('navigation', { name: 'More pages' })).getByRole('link', { name: 'HR contacts' })
    expect(link).toHaveAttribute('aria-current', 'page')

    await userEvent.click(link)

    await waitFor(() => expect(screen.queryByRole('navigation', { name: 'More pages' })).not.toBeInTheDocument())
    expect(router.state.location.pathname).toBe('/contacts')
    expect(openMenu()).toHaveFocus()
  })

  it('moves between the main pages from the bar, closing an open menu', async () => {
    setViewport(width)
    server.use(meSignedIn())
    const { router } = renderApp('/no/such/page')
    await screen.findByRole('heading', { level: 1, name: 'Page not found' })
    await userEvent.click(openMenu())

    await userEvent.click(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: 'Tracker' }))

    expect(await trackerHeading()).toHaveFocus()
    expect(router.state.location.pathname).toBe('/tracker')
    expect(screen.queryByRole('navigation', { name: 'More pages' })).not.toBeInTheDocument()
  })

  it('closes on a tap outside with the backdrop', async () => {
    setViewport(width)
    server.use(meSignedIn())
    renderApp('/')
    await trackerHeading()
    await userEvent.click(openMenu())
    await screen.findByRole('navigation', { name: 'More pages' })

    const backdrop = document.querySelector('[data-mobile-nav-backdrop]')
    expect(backdrop).not.toBeNull()
    await userEvent.click(backdrop as HTMLElement)

    await waitFor(() => expect(screen.queryByRole('navigation', { name: 'More pages' })).not.toBeInTheDocument())
    expect(openMenu()).toHaveAttribute('aria-expanded', 'false')
  })
})

describe('mobile actions', () => {
  it('hides Add job on the Add job page itself', async () => {
    setViewport(PHONE)
    server.use(meSignedIn())
    renderApp('/jobs/new')
    await screen.findByRole('heading', { level: 1, name: /^Add .*job$/i })

    expect(screen.queryByRole('link', { name: 'Add job' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Profile' })).toBeInTheDocument()
    expect(screen.getByRole('navigation', { name: 'Main' })).toBeInTheDocument()
    expect(openMenu()).toBeInTheDocument()
  })

  it('hides the whole navigation while the on-screen keyboard is open, and brings them back with the menu shut', async () => {
    setViewport(PHONE)
    server.use(meSignedIn())
    renderApp('/')
    await trackerHeading()
    await userEvent.click(openMenu())
    await screen.findByRole('navigation', { name: 'More pages' })

    act(() => setKeyboardOpen(true))

    await waitFor(() => expect(screen.queryByRole('button', { name: 'Close menu' })).not.toBeInTheDocument())
    expect(screen.queryByRole('link', { name: 'Profile' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Add job' })).not.toBeInTheDocument()
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument()

    act(() => setKeyboardOpen(false))

    expect(await screen.findByRole('button', { name: 'Open menu' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Profile' })).toBeInTheDocument()
    expect(quickActions().getByRole('link', { name: 'Add job' })).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'More pages' })).not.toBeInTheDocument()
  })
})

describe('sidebar folding', () => {
  it('folds to icons, keeps accessible link names and the hover/focus label, and remembers the choice', async () => {
    setViewport(DESKTOP)
    server.use(meSignedIn())
    const view = renderApp('/')
    await trackerHeading()

    const collapse = screen.getByRole('button', { name: 'Collapse sidebar' })
    expect(collapse).toHaveAttribute('aria-expanded', 'true')
    await userEvent.click(collapse)

    const expand = screen.getByRole('button', { name: 'Expand sidebar' })
    expect(expand).toHaveAttribute('aria-expanded', 'false')
    expect(window.localStorage.getItem(SIDEBAR_STORAGE_KEY)).toBe('collapsed')
    expect(document.querySelector('aside')).toHaveAttribute('data-collapsed', 'true')

    const nav = screen.getByRole('navigation', { name: 'Main' })
    expect(within(nav).getByRole('link', { name: 'Tracker' })).toHaveAttribute('aria-current', 'page')
    expect(within(nav).getByRole('link', { name: 'Explore' })).toHaveAttribute('href', '/explore')
    expect(within(nav).getAllByText('Explore').some((label) => label.getAttribute('aria-hidden') === 'true')).toBe(true)
    expect(within(nav).getAllByText('Explore').some((label) => label.classList.contains('group-hover:block'))).toBe(true)

    // The folded footer keeps the avatar as the user menu button and opens at a normal menu width.
    expect(userMenuButton()).toHaveTextContent('JD')
    expect(screen.queryByText('jane@example.com')).not.toBeInTheDocument()
    await userEvent.click(userMenuButton())
    const menu = await screen.findByRole('menu')
    expect(within(menu).getByRole('menuitem', { name: 'Profile' })).toBeInTheDocument()
    expect(menu).toHaveClass('min-w-56')
    await userEvent.keyboard('{Escape}')

    view.unmount()
    renderApp('/')
    await trackerHeading()
    expect(screen.getByRole('button', { name: 'Expand sidebar' })).toHaveAttribute('aria-expanded', 'false')
    expect(document.querySelector('aside')).toHaveAttribute('data-collapsed', 'true')
  })

  it('starts expanded, then loads a saved folded choice', async () => {
    setViewport(DESKTOP)
    server.use(meSignedIn())
    const view = renderApp('/')
    await trackerHeading()
    expect(screen.getByRole('button', { name: 'Collapse sidebar' })).toHaveAttribute('aria-expanded', 'true')
    view.unmount()

    window.localStorage.setItem(SIDEBAR_STORAGE_KEY, 'collapsed')
    renderApp('/')
    await trackerHeading()
    expect(screen.getByRole('button', { name: 'Expand sidebar' })).toHaveAttribute('aria-expanded', 'false')
  })

  it('still folds when storage is blocked', async () => {
    const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    setViewport(DESKTOP)
    server.use(meSignedIn())
    renderApp('/')
    await trackerHeading()

    await userEvent.click(screen.getByRole('button', { name: 'Collapse sidebar' }))
    expect(screen.getByRole('button', { name: 'Expand sidebar' })).toHaveAttribute('aria-expanded', 'false')
    getItem.mockRestore()
    setItem.mockRestore()
  })

  it('never shows sidebar folding below 1024 px', async () => {
    window.localStorage.setItem(SIDEBAR_STORAGE_KEY, 'collapsed')
    setViewport(TABLET)
    server.use(meSignedIn())
    renderApp('/')
    await trackerHeading()

    expect(screen.queryByRole('button', { name: /sidebar/i })).not.toBeInTheDocument()
    const nav = screen.getByRole('navigation', { name: 'Main' })
    expect(within(nav).getByText('Tracker')).toBeVisible()
    expect(screen.getByRole('link', { name: 'Profile' })).toBeInTheDocument()
  })
})

describe('resizing', () => {
  it('swaps the phone menu for the sidebar when the window grows, and does not bring the menu back', async () => {
    setViewport(TABLET)
    server.use(meSignedIn())
    renderApp('/')
    await trackerHeading()
    await userEvent.click(openMenu())
    await screen.findByRole('navigation', { name: 'More pages' })

    act(() => setViewport(DESKTOP))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Close menu' })).not.toBeInTheDocument())
    expect(screen.queryByRole('button', { name: 'Open menu' })).not.toBeInTheDocument()
    const nav = screen.getByRole('navigation', { name: 'Main' })
    expect(within(nav).getByRole('link', { name: 'Tracker' })).toHaveAttribute('aria-current', 'page')

    act(() => setViewport(TABLET))
    expect(screen.queryByRole('navigation', { name: 'More pages' })).not.toBeInTheDocument()
    expect(openMenu()).toHaveAttribute('aria-expanded', 'false')
  })
})

describe('user menu', () => {
  it('offers the three themes and Sign out, and marks the current theme', async () => {
    setViewport(DESKTOP)
    server.use(meSignedIn())
    renderApp('/')
    await trackerHeading()

    await userEvent.click(userMenuButton())

    expect(await screen.findByRole('menuitemradio', { name: 'System' })).toBeChecked()
    expect(screen.getByRole('menuitemradio', { name: 'Light' })).not.toBeChecked()
    expect(screen.getByRole('menuitemradio', { name: 'Dark' })).not.toBeChecked()
    expect(screen.getByRole('menuitem', { name: 'Sign out' })).toBeInTheDocument()
  })

  it('switches to dark, remembers it, and the choice shows as checked next time', async () => {
    setViewport(DESKTOP)
    server.use(meSignedIn())
    renderApp('/')
    await trackerHeading()
    await userEvent.click(userMenuButton())

    await userEvent.click(await screen.findByRole('menuitemradio', { name: 'Dark' }))

    expect(document.documentElement).toHaveClass('dark')
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark')
    await userEvent.click(userMenuButton())
    expect(await screen.findByRole('menuitemradio', { name: 'Dark' })).toBeChecked()
  })

  it('opens with the keyboard and closes with Escape, returning focus to its button', async () => {
    setViewport(DESKTOP)
    server.use(meSignedIn())
    renderApp('/')
    await trackerHeading()

    userMenuButton().focus()
    await userEvent.keyboard('{Enter}')
    expect(await screen.findByRole('menu')).toBeInTheDocument()

    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument())
    expect(userMenuButton()).toHaveFocus()
  })
})

describe('public frame', () => {
  it('wraps /login in one main landmark with the wordmark and no navigation', async () => {
    server.use(meSignedOut())
    renderApp('/login')

    const heading = await screen.findByRole('heading', { level: 1, name: 'Sign in to JobVault' })
    expect(screen.getByRole('main')).toContainElement(heading)
    expect(screen.getAllByText('JobVault').length).toBeGreaterThan(0)
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Skip to main content' })).toBeInTheDocument()
  })
})
