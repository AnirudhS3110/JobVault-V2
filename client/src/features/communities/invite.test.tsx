import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { forgetInvite, pendingInvite, rememberInvite } from '@/features/communities/pending-invite'
import { meSignedIn, meSignedOut } from '@/test/auth-handlers'
import { expectNoAxeViolations } from '@/test/axe'
import { COMMUNITY_ID, fakeInvite, INVITE_CODE } from '@/test/communities-handlers'
import { dashboardOk } from '@/test/dashboard-handlers'
import { notFoundEnvelope } from '@/test/jobs-handlers'
import { server } from '@/test/msw-server'
import { renderApp } from '@/test/render'
import { http } from 'msw'

const WAIT = { timeout: 5000 }
const PATH = `/invite/${INVITE_CODE}`

afterEach(() => {
  window.sessionStorage.clear()
})

describe('the invite page', () => {
  it('shows the community and sends one request to join', async () => {
    const invite = fakeInvite()
    server.use(meSignedIn(), ...invite.handlers)
    renderApp(PATH)

    expect(await screen.findByRole('heading', { level: 1, name: 'Join Batch 2027' }, WAIT)).toBeInTheDocument()
    expect(screen.getByText('3 members')).toBeInTheDocument()
    await expectNoAxeViolations()

    await userEvent.click(screen.getByRole('button', { name: 'Ask to join' }))
    expect(await screen.findByText(/waiting for approval/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Ask to join' })).not.toBeInTheDocument()
    expect(invite.state.asked).toBe(1)
  }, 30_000)

  it('leads a member into the community', async () => {
    server.use(meSignedIn(), ...fakeInvite('ACTIVE').handlers)
    renderApp(PATH)
    expect(await screen.findByRole('link', { name: 'Open the community' }, WAIT)).toHaveAttribute('href', `/communities/${COMMUNITY_ID}`)
  })

  it.each([
    ['a link that was reset', PATH],
    ['a link that was cut short', '/invite/abc'],
  ])('says so for %s', async (_label, path) => {
    server.use(meSignedIn(), http.get('*/api/communities/invites/:code', () => notFoundEnvelope('Invite not found')))
    renderApp(path)
    expect(await screen.findByRole('heading', { level: 1, name: "This invite link doesn't work" }, WAIT)).toBeInTheDocument()
  })
})

describe('opening an invite link while signed out', () => {
  it('asks to sign in, then comes back to the invite once', async () => {
    server.use(meSignedOut())
    const before = renderApp(PATH)
    await screen.findByRole('heading', { level: 1, name: 'Sign in to JobVault' }, WAIT)
    before.unmount()

    // Google sends the browser back to the home page: a fresh start of the app, now with a session.
    server.use(meSignedIn(), dashboardOk(), ...fakeInvite().handlers)
    const after = renderApp('/')
    expect(await screen.findByRole('heading', { level: 1, name: 'Join Batch 2027' }, WAIT)).toBeInTheDocument()
    expect(after.router.state.location.pathname).toBe(PATH)
    await waitFor(() => expect(pendingInvite()).toBeNull())
    after.unmount()

    renderApp('/')
    expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' }, WAIT)).toBeInTheDocument()
  })

  it('remembers nothing for any other page', async () => {
    server.use(meSignedOut())
    renderApp('/communities')
    await screen.findByRole('heading', { level: 1, name: 'Sign in to JobVault' }, WAIT)
    expect(window.sessionStorage).toHaveLength(0)
  })

  it('keeps only a well-formed code, and reads back only one', () => {
    for (const path of ['/invite/abc', '/invite/', `/x${PATH}`, `${PATH}/more`, `/invite/${'a'.repeat(21)}%`]) rememberInvite(path)
    expect(pendingInvite()).toBeNull()

    rememberInvite(PATH)
    expect(pendingInvite()).toBe(INVITE_CODE)
    window.sessionStorage.setItem('jobvault.pending-invite', '//evil.example')
    expect(pendingInvite()).toBeNull()
    forgetInvite()
    expect(window.sessionStorage).toHaveLength(0)
  })
})
