import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'
import type { Community } from '@/features/communities/community-schemas'
import { backTarget } from '@/features/jobs/back-target'
import type { Job } from '@/features/jobs/job-schemas'
import { LOAD_WAIT, openAddJob, reviewForm, submitLink } from '@/test/add-job-helpers'
import { meSignedIn } from '@/test/auth-handlers'
import { expectNoAxeViolations } from '@/test/axe'
import { COMMUNITY_ID, fakeCommunityServer, makeCommunity } from '@/test/communities-handlers'
import { fakeContributionsServer, makeOwnedJobs } from '@/test/contributions-handlers'
import { PAGE_URL, RESTRICTED_URL } from '@/test/extraction-handlers'
import { jobDetail, JOB_ID, makeJob } from '@/test/jobs-handlers'
import { server } from '@/test/msw-server'
import { renderApp } from '@/test/render'

// Rendering the whole form in jsdom can take a few seconds on a busy machine.
vi.setConfig({ testTimeout: 30_000 })

const FRIENDS_ID = 'd1'.repeat(12)
const CLOSED_ID = 'e2'.repeat(12)
const batch = makeCommunity({ role: 'MEMBER' })
const friends = makeCommunity({ id: FRIENDS_ID, name: 'Friends' })
/** Only moderators may share here, and the person is not one. */
const closed = makeCommunity({ id: CLOSED_ID, name: 'Closed', role: 'MEMBER', sharingPolicy: 'MODERATORS', canShare: false })

function myCommunities(...communities: Community[]) {
  return http.get('*/api/communities', () => HttpResponse.json({ success: true, data: { communities, pendingRequests: [] } }))
}
const communityRadio = () => screen.findByRole('radio', { name: /^Community/ }, LOAD_WAIT)
const box = (name: string) => screen.findByRole('checkbox', { name }, LOAD_WAIT)
const addJob = () => screen.getByRole('button', { name: 'Add job' })

describe('adding a job for communities', () => {
  it('offers the communities that let the person share, and needs at least one', async () => {
    const user = userEvent.setup()
    const { fake } = openAddJob('/jobs/new?mode=manual')
    server.use(myCommunities(batch, closed, friends))
    await user.type(await screen.findByLabelText(/Job title/, undefined, LOAD_WAIT), 'Data Analyst')
    await user.type(screen.getByLabelText(/^Company/), 'Initech')
    await user.type(screen.getByLabelText(/Original posting/), PAGE_URL)
    await user.click(await communityRadio())
    await box('Batch 2027')
    expect(screen.getAllByRole('checkbox').map((item) => item.closest('label')?.textContent)).toEqual(['Batch 2027', 'Friends'])
    await expectNoAxeViolations()

    await user.click(addJob())
    expect(await screen.findByText('Choose at least one community.')).toBeInTheDocument()
    expect(fake.created).toEqual([])

    await user.click(await box('Batch 2027'))
    await user.click(await box('Friends'))
    await user.click(addJob())
    await waitFor(() => expect(fake.created).toHaveLength(1), LOAD_WAIT)
    expect(fake.created[0]).toMatchObject({ visibility: 'COMMUNITY', communityIds: [COMMUNITY_ID, FRIENDS_ID] })
  })

  it('sends no communities when the person changes their mind', async () => {
    const user = userEvent.setup()
    const { fake } = openAddJob(`/jobs/new?mode=manual&community=${COMMUNITY_ID}`)
    server.use(myCommunities(batch))
    expect(await box('Batch 2027')).toBeChecked()
    await user.type(screen.getByLabelText(/Job title/), 'Data Analyst')
    await user.type(screen.getByLabelText(/^Company/), 'Initech')
    await user.type(screen.getByLabelText(/Original posting/), PAGE_URL)
    await user.click(screen.getByRole('radio', { name: /^Public/ }))
    await user.click(addJob())
    await waitFor(() => expect(fake.created).toHaveLength(1), LOAD_WAIT)
    expect(fake.created[0]).toMatchObject({ visibility: 'PUBLIC' })
    expect(fake.created[0]).not.toHaveProperty('communityIds')
  })

  it('says where to go when there is no community to share in', async () => {
    const user = userEvent.setup()
    openAddJob('/jobs/new?mode=manual')
    server.use(myCommunities(closed))
    await user.click(await communityRadio())
    expect(await screen.findByRole('link', { name: 'Go to Communities' })).toHaveAttribute('href', '/communities')
  })
})

describe('sharing from the page of a community', () => {
  it('has a button that leads to Add job, only for those who may share', async () => {
    server.use(meSignedIn(), ...fakeCommunityServer({ community: batch }).handlers)
    const first = renderApp(`/communities/${COMMUNITY_ID}`)
    expect(await screen.findByRole('link', { name: 'Share a job' }, LOAD_WAIT)).toHaveAttribute('href', `/jobs/new?community=${COMMUNITY_ID}`)
    first.unmount()

    server.use(...fakeCommunityServer({ community: { ...batch, canShare: false } }).handlers)
    renderApp(`/communities/${COMMUNITY_ID}`)
    await screen.findByRole('heading', { level: 1, name: 'Batch 2027' }, LOAD_WAIT)
    expect(screen.queryByRole('link', { name: 'Share a job' })).not.toBeInTheDocument()
  })

  it('keeps the community chosen while a link is read and checked', async () => {
    const user = userEvent.setup()
    const { fake, router } = openAddJob(`/jobs/new?community=${COMMUNITY_ID}`, { script: [] })
    server.use(myCommunities(batch, friends))
    await submitLink(user, PAGE_URL)
    await reviewForm()
    expect(router.state.location.search).toContain(`community=${COMMUNITY_ID}`)
    expect(await communityRadio()).toBeChecked()
    expect(await box('Batch 2027')).toBeChecked()
    expect(await box('Friends')).not.toBeChecked()

    await user.click(addJob())
    await waitFor(() => expect(fake.confirms).toHaveLength(1), LOAD_WAIT)
    expect(fake.confirms[0]?.body).toMatchObject({ visibility: 'COMMUNITY', communityIds: [COMMUNITY_ID] })
  })

  it('keeps it when the site cannot be read, and back at the link form', async () => {
    const user = userEvent.setup()
    const { router } = openAddJob(`/jobs/new?community=${COMMUNITY_ID}`)
    server.use(myCommunities(batch))
    await submitLink(user, RESTRICTED_URL)
    expect(await box('Batch 2027')).toBeChecked()
    await user.click(screen.getByRole('button', { name: 'Paste a link instead' }))
    await waitFor(() => expect(router.state.location.search).toBe(`?community=${COMMUNITY_ID}`))
  })

  it.each([
    ['may not share in', CLOSED_ID],
    ['does not know', 'f3'.repeat(12)],
  ])('drops a community in the address that the person %s', async (_label, id) => {
    const user = userEvent.setup()
    const { fake } = openAddJob(`/jobs/new?mode=manual&community=${id}`)
    server.use(myCommunities(batch, closed))
    expect(await box('Batch 2027')).not.toBeChecked()
    await user.type(screen.getByLabelText(/Job title/), 'Data Analyst')
    await user.type(screen.getByLabelText(/^Company/), 'Initech')
    await user.type(screen.getByLabelText(/Original posting/), PAGE_URL)
    await user.click(addJob())
    expect(await screen.findByText('Choose at least one community.')).toBeInTheDocument()
    expect(fake.created).toEqual([])
  })

  it('ignores an address that names no community id', async () => {
    openAddJob('/jobs/new?mode=manual&community=nonsense')
    expect(await communityRadio()).not.toBeChecked()
  })
})

describe('changing where a job is shared', () => {
  function openEdit(job: Partial<Job>) {
    const owned = { ...makeOwnedJobs(1)[0]!, ...job }
    const fake = fakeContributionsServer([owned])
    server.use(meSignedIn(), myCommunities(batch, friends), ...fake.handlers)
    renderApp(`/contributions/${owned.id}/edit`)
    return { fake, user: userEvent.setup() }
  }
  const save = () => screen.getByRole('button', { name: 'Save changes' })

  it('asks before a public job is shared only in communities', async () => {
    const { fake, user } = openEdit({ visibility: 'PUBLIC' })
    await user.click(await communityRadio())
    await user.click(await box('Friends'))
    await user.click(save())
    const dialog = await screen.findByRole('alertdialog', { name: 'Share “Job 1” only in communities?' })
    expect(fake.patches).toEqual([])
    await user.click(within(dialog).getByRole('button', { name: 'Share in communities' }))
    await waitFor(() => expect(fake.patches).toHaveLength(1))
    expect(fake.patches[0]?.body).toEqual({ visibility: 'COMMUNITY', communityIds: [FRIENDS_ID] })
  })

  it('sends the whole list, without asking, when only the communities change', async () => {
    const left = { id: 'ab'.repeat(12), name: 'A community I left' }
    const { fake, user } = openEdit({ visibility: 'COMMUNITY', communities: [left] })
    expect(await box(left.name)).toBeChecked()
    expect(save()).toBeDisabled()
    await user.click(await box('Batch 2027'))
    await user.click(save())
    await waitFor(() => expect(fake.patches).toHaveLength(1))
    expect(fake.patches[0]?.body).toEqual({ visibility: 'COMMUNITY', communityIds: [left.id, COMMUNITY_ID] })
  })

  it('does not send the communities when only something else changes', async () => {
    const { fake, user } = openEdit({ visibility: 'COMMUNITY', communities: [{ id: COMMUNITY_ID, name: 'Batch 2027' }] })
    await box('Batch 2027')
    await user.type(screen.getByLabelText(/Job title/), ' II')
    await user.click(save())
    await waitFor(() => expect(fake.patches).toHaveLength(1))
    expect(fake.patches[0]?.body).toEqual({ title: 'Job 1 II' })
  })

  it('shows and filters community jobs in My contributions', async () => {
    const [first, second] = makeOwnedJobs(2)
    const shared: Job = { ...second!, visibility: 'COMMUNITY', communities: [{ id: COMMUNITY_ID, name: 'Batch 2027' }] }
    server.use(meSignedIn(), ...fakeContributionsServer([first!, shared]).handlers)
    renderApp('/contributions')
    await screen.findByRole('link', { name: 'Job 1' }, LOAD_WAIT)
    await userEvent.click(screen.getByRole('radio', { name: 'Community' }))
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Job 1' })).not.toBeInTheDocument())
    expect(screen.getByText('Shared in Batch 2027')).toBeInTheDocument()
  })
})

describe('the page of a community job', () => {
  it('names the communities to a member and leads back to the one they came from', async () => {
    const job = makeJob({ visibility: 'COMMUNITY', communities: [{ id: COMMUNITY_ID, name: 'Batch 2027' }] })
    server.use(meSignedIn(), ...fakeCommunityServer({ community: batch, jobs: [job] }).handlers, jobDetail(job))
    const { router } = renderApp(`/communities/${COMMUNITY_ID}`)
    await userEvent.click(await screen.findByRole('link', { name: 'Backend Engineer' }, LOAD_WAIT))
    expect(await screen.findByText('Shared in Batch 2027', undefined, LOAD_WAIT)).toBeInTheDocument()
    expect(router.state.location.pathname).toBe(`/jobs/${JOB_ID}`)
    await userEvent.click(screen.getByRole('link', { name: 'Back to the community' }))
    expect(router.state.location.pathname).toBe(`/communities/${COMMUNITY_ID}`)
  })

  it('accepts only the address of a community as the way back', () => {
    const path = `/communities/${COMMUNITY_ID}`
    expect(backTarget({ from: `${path}?q=api&page=2` }).to).toBe(`${path}?q=api&page=2`)
    for (const from of ['/communities/x', `${path}/more`, `/${path}`, `//evil.example${path}`]) {
      expect(backTarget({ from }).to).toBe('/explore')
    }
  })
})
