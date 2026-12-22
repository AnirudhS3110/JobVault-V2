import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { meSignedIn } from '@/test/auth-handlers'
import { trackerEmpty } from '@/test/tracker-handlers'
import { server } from '@/test/msw-server'
import { renderApp } from '@/test/render'

// The signed-in landing page is the tracker, which asks for its records (unhandled requests fail the test).
beforeEach(() => {
  server.use(trackerEmpty())
})

describe('application routes', () => {
  it('opens the tracker from the home address, inside the main landmark', async () => {
    server.use(meSignedIn())
    renderApp('/')

    const heading = await screen.findByRole('heading', { level: 1, name: 'Tracker' })
    expect(screen.getByRole('main')).toContainElement(heading)
  })

  it('offers a skip link that targets the main landmark', async () => {
    server.use(meSignedIn())
    renderApp('/')

    await screen.findByRole('heading', { level: 1, name: 'Tracker' })
    const skipLink = screen.getByRole('link', { name: 'Skip to main content' })
    expect(skipLink).toHaveAttribute('href', '#main-content')
    expect(screen.getByRole('main')).toHaveAttribute('id', 'main-content')
  })

  it('shows the not-found page for an unknown path and links back home', async () => {
    server.use(meSignedIn())
    const { router } = renderApp('/no/such/page')

    expect(await screen.findByRole('heading', { level: 1, name: 'Page not found' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('link', { name: 'Back to home' }))

    expect(router.state.location.pathname).toBe('/tracker')
    expect(await screen.findByRole('heading', { level: 1, name: 'Tracker' })).toBeInTheDocument()
  })
})
