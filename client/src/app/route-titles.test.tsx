import { act, screen, waitFor } from '@testing-library/react'
import { matchRoutes } from 'react-router-dom'
import { beforeEach, describe, expect, it } from 'vitest'
import { titleFromMatches } from '@/app/route-handle'
import { routes } from '@/app/routes'
import { meSignedIn, meSignedOut } from '@/test/auth-handlers'
import { dashboardOk } from '@/test/dashboard-handlers'
import { server } from '@/test/msw-server'
import { renderApp } from '@/test/render'

function titleAt(path: string): string {
  const matches = matchRoutes(routes, path) ?? []
  return titleFromMatches(
    matches.map((match) => {
      const handle: unknown = match.route.handle // typed `any` by React Router
      return { handle }
    }),
  )
}

describe('the title of every route', () => {
  it.each([
    ['/', 'Dashboard – JobVault'],
    ['/explore', 'Explore jobs – JobVault'],
    ['/for-you', 'For you – JobVault'],
    ['/jobs/new', 'Add job – JobVault'],
    ['/jobs/665f1c2e9b1e8a0012345678', 'Job – JobVault'],
    ['/tracker', 'Tracker – JobVault'],
    ['/profile', 'Profile – JobVault'],
    ['/communities', 'Communities – JobVault'],
    ['/communities/665f1c2e9b1e8a0012345678', 'Community – JobVault'],
    ['/contacts', 'HR contacts – JobVault'],
    ['/invite/aaaaaaaaaaaaaaaaaaaaaa', 'Invitation – JobVault'],
    ['/contributions', 'My contributions – JobVault'],
    ['/contributions/665f1c2e9b1e8a0012345678/edit', 'Edit job – JobVault'],
    ['/login', 'Sign in – JobVault'],
    ['/share', 'Add job – JobVault'],
    ['/no/such/page', 'Page not found – JobVault'],
    ['/dev/components', 'Components – JobVault'],
  ])('%s is titled %s', (path, title) => {
    expect(titleAt(path)).toBe(title)
  })
})

describe('title and focus in the real application', () => {
  beforeEach(() => {
    server.use(dashboardOk())
  })

  it('titles the signed-in landing page and does not move focus on first load', async () => {
    server.use(meSignedIn())
    renderApp('/')

    await screen.findByRole('heading', { level: 1, name: 'Dashboard' })
    // The title is set in an effect, which can run a moment after the page is on screen.
    await waitFor(() => expect(document.title).toBe('Dashboard – JobVault'))
    expect(document.body).toHaveFocus()
  })

  it('titles the login page for a visitor', async () => {
    server.use(meSignedOut())
    renderApp('/')

    await screen.findByRole('heading', { level: 1, name: 'Sign in to JobVault' })
    await waitFor(() => expect(document.title).toBe('Sign in – JobVault'))
  })

  it('retitles and focuses the new heading when the person moves to another page', async () => {
    server.use(meSignedIn())
    const { router } = renderApp('/')
    await screen.findByRole('heading', { level: 1, name: 'Dashboard' })

    await act(() => router.navigate('/no/such/page'))

    const heading = await screen.findByRole('heading', { level: 1, name: 'Page not found' })
    await waitFor(() => expect(document.title).toBe('Page not found – JobVault'))
    expect(heading).toHaveFocus()
  })
})
