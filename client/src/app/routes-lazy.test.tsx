import { act, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { titleFromMatches } from '@/app/route-handle'
import { routes } from '@/app/routes'
import { meSignedIn } from '@/test/auth-handlers'
import { trackerEmpty } from '@/test/tracker-handlers'
import { server } from '@/test/msw-server'
import { flattenRoutes, renderApp } from '@/test/render'

// The profile chunk cannot be fetched (a stale deploy, or no network). Every other page loads normally.
vi.mock('@/features/profile/profile-page', () => {
  throw new Error('Failed to fetch dynamically imported module: https://jobvault.example/assets/profile-secret-1a2b3c.js')
})

// The pages that must not be in the first download. The 404 page is eager on purpose: it is tiny and it is where
// a person who followed a bad link lands.
// `/` has no page of its own: it forwards to the tracker.
const pageRoutes = flattenRoutes(routes).filter((route) => route.handle !== undefined && route.path !== '*' && !route.index)

let consoleError: MockInstance

beforeEach(() => {
  server.use(meSignedIn(), trackerEmpty())
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

afterEach(() => {
  consoleError.mockRestore()
})

describe('the route table', () => {
  it('has every page, each loaded on demand and none imported up front', () => {
    expect(pageRoutes.map((route) => route.path ?? 'index')).toEqual([
      'login',
      'share',
      'explore',
      'for-you',
      'jobs/new',
      'jobs/:id',
      'tracker',
      'contributions',
      'pending',
      'extension',
      'communities',
      'communities/:id',
      'contacts',
      'invite/:code',
      'profile',
      'contributions/:id/edit',
      // The development gallery exists only when the tests run in development mode, which they do.
      'dev/components',
    ])
    for (const route of pageRoutes) {
      expect(route.lazy, `${route.path ?? 'index'} is lazy`).toBeTypeOf('function')
      expect(route.element, `${route.path ?? 'index'} has no element`).toBeUndefined()
      expect(route.Component, `${route.path ?? 'index'} has no component`).toBeUndefined()
    }
  })

  it('keeps the title of every page in the table itself, so it needs no chunk', () => {
    for (const route of pageRoutes) {
      const handle: unknown = route.handle // typed `any` by React Router
      // "JobVault" alone is what a route without a usable title gets.
      expect(titleFromMatches([{ handle }]), `${route.path ?? 'index'} has a title`).not.toBe('JobVault')
    }
  })
})

describe('the first load', () => {
  it('shows the session splash at once, not a blank page, while the first page loads', () => {
    renderApp('/')

    // Nothing has been awaited: the page chunk is still on its way and no layout has rendered yet.
    expect(screen.getByRole('status')).toHaveTextContent('Checking your session…')
  })

  it('then shows the page', async () => {
    renderApp('/')
    expect(await screen.findByRole('heading', { level: 1, name: 'Tracker' })).toBeInTheDocument()
  })
})

describe('moving to a page that is loaded on demand', () => {
  it('sets the title and moves focus to its heading once the page is there', async () => {
    const { router } = renderApp('/')
    await screen.findByRole('heading', { level: 1, name: 'Tracker' })

    await act(() => router.navigate('/jobs/new'))

    const heading = await screen.findByRole('heading', { level: 1, name: 'Add a job' })
    expect(heading).toHaveFocus()
    expect(document.title).toBe('Add job – JobVault')
  })
})

describe('a page that cannot be loaded', () => {
  it('shows the load screen inside the shell, with a reload button, and never the error text', async () => {
    renderApp('/profile')

    const heading = await screen.findByRole('heading', { level: 1, name: "This page couldn't load" })
    expect(heading).toHaveFocus()
    expect(screen.getByRole('main')).toContainElement(heading)
    expect(screen.getByRole('navigation', { name: 'Main' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Jane Doe/ })).toBeInTheDocument()
    expect(document.body).not.toHaveTextContent('profile-secret')
    expect(document.body).not.toHaveTextContent('dynamically imported')
  })

  it('writes the cause to the console, so it is not swallowed', async () => {
    renderApp('/profile')
    await screen.findByRole('heading', { level: 1, name: "This page couldn't load" })

    // Vitest wraps the error of a mock that throws, so only its kind is checked here.
    expect(consoleError).toHaveBeenCalledWith('A page could not be loaded', expect.any(Error))
  })

  it('reloads the browser page when the person asks', async () => {
    const reload = vi.fn()
    const original = window.location
    Object.defineProperty(window, 'location', { configurable: true, value: { ...original, reload } })
    try {
      renderApp('/profile')
      await userEvent.click(await screen.findByRole('button', { name: 'Reload the page' }))
      expect(reload).toHaveBeenCalledTimes(1)
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: original })
    }
  })

  it('is reached from another page by following the link, and the sidebar still leads to pages that load', async () => {
    renderApp('/')
    await screen.findByRole('heading', { level: 1, name: 'Tracker' })

    await userEvent.click(screen.getByRole('button', { name: /Jane Doe/ }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Profile' }))
    await screen.findByRole('heading', { level: 1, name: "This page couldn't load" })

    await userEvent.click(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: 'Tracker' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Tracker' })).toHaveFocus()
    expect(screen.queryByText("This page couldn't load")).not.toBeInTheDocument()
  })
})
