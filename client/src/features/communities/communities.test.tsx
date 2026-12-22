import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Community } from '@/features/communities/community-schemas'
import { meSignedIn } from '@/test/auth-handlers'
import { expectNoAxeViolations } from '@/test/axe'
import { COMMUNITY_ID, fakeCommunityServer, INVITE_CODE, makeCommunity, makeMember } from '@/test/communities-handlers'
import { makeJobs } from '@/test/jobs-handlers'
import { server } from '@/test/msw-server'
import { renderApp } from '@/test/render'

const WAIT = { timeout: 5000 }
const SLOW = 30_000
const PATH = `/communities/${COMMUNITY_ID}`

const JOBS = makeJobs(2).map((job) => ({
  ...job,
  visibility: 'COMMUNITY' as const,
  communities: [{ id: COMMUNITY_ID, name: 'Batch 2027' }],
}))

beforeEach(() => {
  server.use(meSignedIn())
})

/** Opens a page of a community in which the caller has `role`. */
async function open(role: Community['role'], path = PATH, waiting: string[] = []) {
  const members = [
    makeMember('m-asha', 'Asha', 'ADMIN', role === 'ADMIN'),
    makeMember('m-ravi', 'Ravi', 'MODERATOR', role === 'MODERATOR'),
    makeMember('m-meera', 'Meera', 'MEMBER', role === 'MEMBER'),
    makeMember('m-kiran', 'Kiran', 'MEMBER'),
  ]
  const fake = fakeCommunityServer({ community: makeCommunity({ role }), members, waiting, jobs: JOBS })
  server.use(...fake.handlers)
  const app = renderApp(path)
  await screen.findByRole('heading', { level: 1, name: 'Batch 2027' }, WAIT)
  return { ...fake, ...app, user: userEvent.setup() }
}

async function memberRow(name: string): Promise<HTMLElement> {
  const list = await screen.findByRole('list', { name: 'Members' })
  const row = within(list)
    .getAllByRole('listitem')
    .find((item) => within(item).queryByText(new RegExp(`^${name}`)))
  if (!row) throw new Error(`${name} is not listed`)
  return row
}
async function openMenu(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(within(await memberRow(name)).getByRole('button', { name: `Actions for ${name}` }))
  return screen.findByRole('menu')
}

describe('the list of communities', () => {
  function listAnswers(communities: Community[], pending: string[] = []) {
    return http.get('*/api/communities', () =>
      HttpResponse.json({
        success: true,
        data: {
          communities,
          pendingRequests: pending.map((name) => ({ community: { id: 'd1'.repeat(12), name }, requestedAt: '2026-12-20T12:00:00.000Z' })),
        },
      }),
    )
  }

  it('shows each community with the role and size, and the requests still waiting', async () => {
    server.use(listAnswers([makeCommunity({ pendingCount: 2 })], ['Alumni']))
    renderApp('/communities')

    const list = await screen.findByRole('list', { name: 'Your communities' }, WAIT)
    expect(within(list).getByRole('link', { name: 'Batch 2027' })).toHaveAttribute('href', PATH)
    expect(list).toHaveTextContent('3 members · Admin · 2 waiting to join')
    expect(list).toHaveTextContent('Admin')
    expect(screen.getByText('Alumni')).toBeInTheDocument()
    await expectNoAxeViolations()
  }, SLOW)

  it('withdraws a request', async () => {
    let pending = ['Alumni']
    server.use(
      http.get('*/api/communities', () =>
        HttpResponse.json({
          success: true,
          data: {
            communities: [],
            pendingRequests: pending.map((name) => ({ community: { id: 'd1'.repeat(12), name }, requestedAt: '2026-12-20T12:00:00.000Z' })),
          },
        }),
      ),
      http.delete(`*/api/communities/${'d1'.repeat(12)}/members/me`, () => {
        pending = []
        return HttpResponse.json({ success: true, data: { left: true } })
      }),
    )
    renderApp('/communities')
    await userEvent.click(await screen.findByRole('button', { name: 'Withdraw request to join Alumni' }, WAIT))

    await waitFor(() => expect(screen.queryByText('Alumni')).not.toBeInTheDocument())
    expect(screen.getByRole('heading', { name: 'You are not in a community yet' })).toBeInTheDocument()
  })

  it('creates a community and goes to its members, where the invite link is', async () => {
    const fake = fakeCommunityServer({ community: makeCommunity(), members: [makeMember('m-asha', 'Asha', 'ADMIN', true)] })
    const bodies: unknown[] = []
    server.use(
      http.post('*/api/communities', async ({ request }) => {
        bodies.push(await request.json())
        return HttpResponse.json({ success: true, data: { community: makeCommunity() } }, { status: 201 })
      }),
      listAnswers([]),
      ...fake.handlers,
    )
    const user = userEvent.setup()
    const { router } = renderApp('/communities')
    await user.click(await screen.findByRole('button', { name: 'Create a community' }, WAIT))

    await user.click(screen.getByRole('button', { name: 'Create' }))
    expect(await screen.findByText('Give the community a name.')).toBeInTheDocument()
    expect(bodies).toEqual([])

    await user.type(screen.getByRole('textbox', { name: /Name/ }), '  Batch 2027 ')
    await user.click(screen.getByRole('button', { name: 'Create' }))
    expect(await screen.findByRole('textbox', { name: 'Invite link' }, WAIT)).toHaveValue(`${window.location.origin}/invite/${INVITE_CODE}`)
    expect(bodies).toEqual([{ name: 'Batch 2027', description: null }])
    expect(router.state.location.pathname + router.state.location.search).toBe(`${PATH}?tab=members`)
  })
})

describe('the jobs of a community', () => {
  it('lists, opens and searches them; a member can save but not remove', async () => {
    const { user } = await open('MEMBER')
    const list = await screen.findByRole('list', { name: 'Jobs' })
    expect(within(list).getByRole('link', { name: 'Job 1' })).toHaveAttribute('href', `/jobs/${JOBS[0]?.id}`)
    expect(within(list).getAllByRole('button', { name: /Save/ })).toHaveLength(2)
    expect(screen.queryByRole('button', { name: /Remove/ })).not.toBeInTheDocument()
    await expectNoAxeViolations()

    await user.type(screen.getByRole('searchbox'), 'job 2{Enter}')
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Job 1' })).not.toBeInTheDocument())
    expect(screen.getByRole('link', { name: 'Job 2' })).toBeInTheDocument()
  }, SLOW)

  it('lets a moderator remove one after confirming', async () => {
    const { user, writes } = await open('MODERATOR')
    await user.click(await screen.findByRole('button', { name: 'Remove Job 1 from this community' }))
    const dialog = await screen.findByRole('alertdialog')
    expect(writes).toEqual([])

    await user.click(within(dialog).getByRole('button', { name: 'Remove from community' }))
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Job 1' })).not.toBeInTheDocument())
    expect(writes).toEqual([{ call: `DELETE /jobs/${JOBS[0]?.id}` }])
  })
})

describe('the members of a community', () => {
  const MEMBERS = `${PATH}?tab=members`

  it('shows a member the people and roles, without the invite link, requests or actions', async () => {
    await open('MEMBER', MEMBERS)
    expect(await memberRow('Asha')).toHaveTextContent('Admin')
    expect(await memberRow('Meera')).toHaveTextContent('(you)')
    expect(screen.queryByRole('textbox', { name: 'Invite link' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Requests to join' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Actions for/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Settings' })).not.toBeInTheDocument()
  })

  it('lets a moderator answer requests', async () => {
    const { user, writes } = await open('MODERATOR', MEMBERS, ['Dev', 'Zed'])
    await screen.findByRole('list', { name: 'Requests to join' })
    await expectNoAxeViolations()

    await user.click(screen.getByRole('button', { name: 'Approve Dev' }))
    expect(await screen.findByText('Dev is now a member')).toBeInTheDocument()
    expect(await memberRow('Dev')).toBeInTheDocument()

    await user.click(await screen.findByRole('button', { name: 'Decline Zed' }))
    expect(await screen.findByText('Nobody is waiting to join.')).toBeInTheDocument()
    expect(writes.map((write) => write.call)).toEqual(['POST /requests/request-Dev/approve', 'DELETE /requests/request-Zed'])
  }, SLOW)

  it('gives a moderator actions only for ordinary members, and only to remove them', async () => {
    const { user, writes } = await open('MODERATOR', MEMBERS)
    expect(within(await memberRow('Asha')).queryByRole('button')).not.toBeInTheDocument()
    const menu = await openMenu(user, 'Kiran')
    expect(within(menu).getAllByRole('menuitem')).toHaveLength(1)

    await user.click(within(menu).getByRole('menuitem', { name: 'Remove from community…' }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Remove member' }))
    await waitFor(() => expect(screen.queryByText('Kiran')).not.toBeInTheDocument())
    expect(writes).toEqual([{ call: 'DELETE /members/m-kiran' }])
  })

  it('lets the admin appoint a moderator, and hand the community over after confirming', async () => {
    const { user, writes } = await open('ADMIN', MEMBERS)
    await user.click(within(await openMenu(user, 'Kiran')).getByRole('menuitem', { name: 'Make moderator' }))
    await waitFor(async () => expect(await memberRow('Kiran')).toHaveTextContent('Moderator'))

    await user.click(within(await openMenu(user, 'Ravi')).getByRole('menuitem', { name: 'Make admin…' }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Hand over' }))
    await waitFor(async () => expect(await memberRow('Ravi')).toHaveTextContent('Admin'))
    expect(screen.queryByRole('link', { name: 'Settings' })).not.toBeInTheDocument()
    expect(writes).toEqual([
      { call: 'PATCH /members/m-kiran', body: { role: 'MODERATOR' } },
      { call: 'POST /admin', body: { membershipId: 'm-ravi' } },
    ])
  })

  it('lets a member leave, but offers that to nobody who is the admin', async () => {
    const { user, writes, router } = await open('MEMBER', MEMBERS)
    await user.click(await screen.findByRole('button', { name: 'Leave community' }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Leave community' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Communities' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/communities')
    expect(writes).toEqual([{ call: 'DELETE /members/me' }])
  })

  it('does not offer the admin to leave', async () => {
    await open('ADMIN', MEMBERS)
    await memberRow('Asha')
    expect(screen.queryByRole('button', { name: 'Leave community' })).not.toBeInTheDocument()
  })

  it('copies the invite link, and replaces it after a reset', async () => {
    const { user } = await open('ADMIN', MEMBERS)
    await user.click(await screen.findByRole('button', { name: 'Copy link' }))
    expect(await screen.findByText('Invite link copied')).toBeInTheDocument()
    expect(await window.navigator.clipboard.readText()).toBe(`${window.location.origin}/invite/${INVITE_CODE}`)

    await user.click(screen.getByRole('button', { name: 'Reset link' }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Reset link' }))
    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: 'Invite link' })).toHaveValue(`${window.location.origin}/invite/${'n'.repeat(22)}`),
    )
  })
})

describe('the settings of a community', () => {
  const SETTINGS = `${PATH}?tab=settings`

  it('changes who can share, and the name', async () => {
    const { user, writes } = await open('ADMIN', SETTINGS)
    expect(screen.getByRole('radio', { name: /^Everyone/ })).toBeChecked()
    await expectNoAxeViolations()

    await user.click(screen.getByRole('radio', { name: /^Only the admin and moderators/ }))
    await waitFor(() => expect(screen.getByRole('radio', { name: /^Only the admin and moderators/ })).toBeChecked())
    await waitFor(() => expect(screen.getByRole('radio', { name: /^Everyone/ })).toBeEnabled())

    const name = screen.getByRole('textbox', { name: /Name/ })
    await user.clear(name)
    await user.type(name, 'Batch 2028')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Batch 2028' })).toBeInTheDocument()
    expect(writes).toEqual([
      { call: 'PATCH ', body: { sharingPolicy: 'MODERATORS' } },
      { call: 'PATCH ', body: { name: 'Batch 2028', description: 'Placement season' } },
    ])
  }, SLOW)

  it('goes back to the saved rule and says so when the server refuses', async () => {
    const { user } = await open('ADMIN', SETTINGS)
    server.use(
      http.patch(`*/api/communities/${COMMUNITY_ID}`, () =>
        HttpResponse.json({ success: false, error: { code: 'FORBIDDEN', message: 'Not allowed' } }, { status: 403 }),
      ),
    )
    await user.click(screen.getByRole('radio', { name: /^Only the admin and moderators/ }))
    expect(await screen.findByText('Not allowed')).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /^Everyone/ })).toBeChecked()
  })

  it('deletes the community after confirming', async () => {
    const { user, writes } = await open('ADMIN', SETTINGS)
    await user.click(screen.getByRole('button', { name: 'Delete community' }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete community' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Communities' })).toBeInTheDocument()
    expect(writes).toEqual([{ call: 'DELETE ' }])
  })

  it('shows the jobs to anyone else who opens the settings address', async () => {
    await open('MODERATOR', SETTINGS)
    expect(await screen.findByRole('list', { name: 'Jobs' })).toBeInTheDocument()
    expect(screen.queryByRole('radio')).not.toBeInTheDocument()
  })
})

describe('a community the person cannot open', () => {
  it.each([
    ['deleted, or not theirs', PATH],
    ['not a community address at all', '/communities/nonsense'],
  ])('says it is not available: %s', async (_label, path) => {
    const fake = fakeCommunityServer({ community: makeCommunity() })
    fake.state.gone = true
    server.use(...fake.handlers)
    renderApp(path)
    expect(await screen.findByRole('heading', { level: 1, name: "This community isn't available" }, WAIT)).toBeInTheDocument()
  })
})
