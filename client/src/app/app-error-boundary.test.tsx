import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { meSignedIn } from '@/test/auth-handlers'
import { server } from '@/test/msw-server'
import { renderApp } from '@/test/render'

// Two pages are replaced: the tracker throws while rendering, Explore is a stand-in that works. The crash is
// the thing under test, and no real page can be made to throw because every response is validated.
vi.mock('@/features/applications/tracker-page', () => ({
  TrackerPage: () => {
    throw new Error('boom: internal detail')
  },
}))
vi.mock('@/features/jobs/explore-page', async () => {
  const { createElement } = await import('react')
  return { ExplorePage: () => createElement('h1', null, 'Explore stand-in') }
})

let consoleError: MockInstance

beforeEach(() => {
  server.use(meSignedIn())
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

afterEach(() => {
  consoleError.mockRestore()
})

describe('a page that crashes', () => {
  it('is replaced by the error screen while the sidebar and user menu stay', async () => {
    renderApp('/')

    const heading = await screen.findByRole('heading', { level: 1, name: 'This page stopped working' })
    await waitFor(() => expect(heading).toHaveFocus())
    expect(screen.getByRole('main')).toContainElement(heading)
    expect(screen.getByRole('navigation', { name: 'Main' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Jane Doe/ })).toBeInTheDocument()
    expect(document.body).not.toHaveTextContent('internal detail')
  })

  it('is left behind by navigating to another page, which then gets the focus', async () => {
    renderApp('/')
    await screen.findByRole('heading', { level: 1, name: 'This page stopped working' })

    await userEvent.click(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: 'Explore' }))

    const heading = await screen.findByRole('heading', { level: 1, name: 'Explore stand-in' })
    expect(heading).toHaveFocus()
    expect(screen.queryByText('This page stopped working')).not.toBeInTheDocument()
  })

  it('shows the error screen again when the person tries again and it still fails', async () => {
    renderApp('/')
    await screen.findByRole('heading', { level: 1, name: 'This page stopped working' })

    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))

    expect(await screen.findByRole('heading', { level: 1, name: 'This page stopped working' })).toHaveFocus()
  })
})
