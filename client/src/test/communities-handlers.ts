import { http, HttpResponse } from 'msw'
import type { Community, CommunityRole, Member } from '@/features/communities/community-schemas'
import type { Job } from '@/features/jobs/job-schemas'
import { notFoundEnvelope } from '@/test/jobs-handlers'

// Bodies and rules follow docs/API.md "Communities".

export const COMMUNITY_ID = 'c0'.repeat(12)
export const INVITE_CODE = 'q3Jx0b7mT1u9cYk2VwZr8A'

export function makeCommunity(overrides: Partial<Community> = {}): Community {
  const role = overrides.role ?? 'ADMIN'
  return {
    id: COMMUNITY_ID,
    name: 'Batch 2027',
    description: 'Placement season',
    sharingPolicy: 'EVERYONE',
    role,
    canShare: true,
    memberCount: 3,
    ...(role !== 'MEMBER' && { pendingCount: 0, inviteCode: INVITE_CODE }),
    ...overrides,
  }
}

export function makeMember(id: string, name: string, role: CommunityRole, isMe = false): Member {
  return { id, user: { name, profilePicture: null }, role, joinedAt: '2026-12-15T12:00:00.000Z', isMe }
}

function ok(data: unknown, status = 200) {
  return HttpResponse.json({ success: true, data }, { status })
}
function pageOf(total: number, limit = 50) {
  return { page: 1, limit, total, totalPages: Math.ceil(total / limit) }
}

interface FakeCommunity {
  community: Community
  members?: Member[]
  /** Names of the people waiting to join; the request id is `request-<name>`. */
  waiting?: string[]
  jobs?: Job[]
}

/**
 * One community in memory, so a change really shows in the next `GET`. The caller's role is `community.role`. Every
 * write is recorded in `writes` as "METHOD path" with its body. `gone` makes the community a 404, as after leaving it.
 */
export function fakeCommunityServer({ community, members = [], waiting = [], jobs = [] }: FakeCommunity) {
  const state = { community, members, waiting, jobs, gone: false }
  const writes: { call: string; body?: unknown }[] = []
  const base = `*/api/communities/${community.id}`

  const view = (): Community => ({
    ...state.community,
    ...(state.community.role !== 'MEMBER' && { pendingCount: state.waiting.length }),
  })
  const record = async (request: Request) => {
    const text = await request.text()
    const body: unknown = text ? JSON.parse(text) : undefined
    writes.push({ call: `${request.method} ${new URL(request.url).pathname.replace(`/api/communities/${community.id}`, '')}`, body })
    return body
  }

  const handlers = [
    http.get('*/api/communities', () => ok({ communities: state.gone ? [] : [view()], pendingRequests: [] })),
    http.get(base, () => (state.gone ? notFoundEnvelope('Community not found') : ok({ community: view() }))),
    http.patch(base, async ({ request }) => {
      state.community = { ...state.community, ...((await record(request)) as Partial<Community>) }
      return ok({ community: view() })
    }),
    http.delete(base, async ({ request }) => {
      await record(request)
      state.gone = true
      return ok({ deleted: true })
    }),
    http.post(`${base}/invite-code`, async ({ request }) => {
      await record(request)
      const inviteCode = 'n'.repeat(22)
      state.community = { ...state.community, inviteCode }
      return ok({ inviteCode })
    }),
    http.post(`${base}/admin`, async ({ request }) => {
      const { membershipId } = (await record(request)) as { membershipId: string }
      state.community = { ...state.community, role: 'MODERATOR' }
      state.members = state.members.map((member) =>
        member.id === membershipId ? { ...member, role: 'ADMIN' } : member.isMe ? { ...member, role: 'MODERATOR' } : member,
      )
      return ok({ community: view() })
    }),
    http.get(`${base}/requests`, () =>
      ok({
        requests: state.waiting.map((name) => ({
          id: `request-${name}`,
          user: { name, profilePicture: null },
          requestedAt: '2026-12-20T12:00:00.000Z',
        })),
        pagination: pageOf(state.waiting.length),
      }),
    ),
    http.post(`${base}/requests/:id/approve`, async ({ request, params }) => {
      await record(request)
      const name = String(params.id).replace('request-', '')
      state.waiting = state.waiting.filter((item) => item !== name)
      state.members = [...state.members, makeMember(`member-${name}`, name, 'MEMBER')]
      return ok({ approved: true })
    }),
    http.delete(`${base}/requests/:id`, async ({ request, params }) => {
      await record(request)
      state.waiting = state.waiting.filter((item) => `request-${item}` !== params.id)
      return ok({ declined: true })
    }),
    http.get(`${base}/members`, () => ok({ members: state.members, pagination: pageOf(state.members.length) })),
    http.delete(`${base}/members/me`, async ({ request }) => {
      await record(request)
      state.gone = true
      return ok({ left: true })
    }),
    http.patch(`${base}/members/:id`, async ({ request, params }) => {
      const { role } = (await record(request)) as { role: CommunityRole }
      state.members = state.members.map((member) => (member.id === params.id ? { ...member, role } : member))
      return ok({ role })
    }),
    http.delete(`${base}/members/:id`, async ({ request, params }) => {
      await record(request)
      state.members = state.members.filter((member) => member.id !== params.id)
      return ok({ removed: true })
    }),
    http.get(`${base}/jobs`, ({ request }) => {
      const q = (new URL(request.url).searchParams.get('q') ?? '').toLowerCase()
      const found = state.jobs.filter((job) => job.title.toLowerCase().includes(q))
      return ok({ jobs: found, pagination: pageOf(found.length, 20) })
    }),
    http.delete(`${base}/jobs/:id`, async ({ request, params }) => {
      await record(request)
      state.jobs = state.jobs.filter((job) => job.id !== params.id)
      return ok({ removed: true })
    }),
  ]
  return { handlers, state, writes }
}

/** An invite that has not been used yet; asking to join makes it pending. */
export function fakeInvite(status: 'NONE' | 'PENDING' | 'ACTIVE' = 'NONE') {
  const state = { status, asked: 0 }
  const body = () =>
    ok({
      community: { name: 'Batch 2027', description: 'Placement season', memberCount: 3 },
      status: state.status,
      communityId: state.status === 'ACTIVE' ? COMMUNITY_ID : null,
    })
  const handlers = [
    http.get(`*/api/communities/invites/${INVITE_CODE}`, body),
    http.post(`*/api/communities/invites/${INVITE_CODE}/requests`, () => {
      state.asked += 1
      state.status = 'PENDING'
      return body()
    }),
  ]
  return { handlers, state }
}
