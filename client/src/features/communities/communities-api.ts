import {
  communityBodySchema,
  communityListSchema,
  communitySeenSchema,
  inviteSchema,
  joinRequestListSchema,
  memberListSchema,
  newJobsSchema,
  type Community,
  type CommunityList,
  type CommunitySeen,
  type Invite,
  type JoinRequestList,
  type MemberList,
  type NewJobs,
  type SharingPolicy,
} from '@/features/communities/community-schemas'
import { jobListSchema, type JobList } from '@/features/jobs/job-schemas'
import { EXPLORE_PAGE_SIZE, type ExploreParams } from '@/features/jobs/jobs-api'
import { env } from '@/lib/env'
import { apiDelete, apiGet, apiPatch, apiPost } from '@/services/api-client'
import { parseResponse } from '@/services/parse-response'

/**
 * Query keys of the communities feature. The jobs of a community are under `['jobs']` instead, so saving a job updates
 * them together with Explore and the job page.
 */
export const communityKeys = {
  all: ['communities'] as const,
  list: ['communities', 'list'] as const,
  newJobs: ['communities', 'new-jobs'] as const,
  detail: (id: string) => ['communities', 'detail', id] as const,
  members: (id: string, page: number) => ['communities', 'members', id, page] as const,
  requests: (id: string) => ['communities', 'requests', id] as const,
  invite: (code: string) => ['communities', 'invite', code] as const,
  jobs: (id: string, params: ExploreParams) => ['jobs', 'community', id, params] as const,
}

/** The text of a new or edited community; an empty description is sent as `null`. */
export interface CommunityText {
  name: string
  description: string | null
}

export async function fetchCommunities(signal?: AbortSignal): Promise<CommunityList> {
  return parseResponse(communityListSchema, await apiGet<unknown>('/communities', { signal }))
}

export async function fetchNewJobs(signal?: AbortSignal): Promise<NewJobs> {
  return parseResponse(newJobsSchema, await apiGet<unknown>('/communities/new-jobs', { signal }))
}

/** The address of a community's picture, versioned so a new picture is not masked by the browser cache. */
export function communityPictureUrl(community: Pick<Community, 'id' | 'pictureVersion'>): string | null {
  if (!community.pictureVersion) return null
  const id = encodeURIComponent(community.id)
  const version = encodeURIComponent(community.pictureVersion)
  return `${env.apiBaseUrl}/communities/${id}/picture?v=${version}`
}

/** Marks the community's jobs up to `upTo` (the newest share time on screen) as seen. */
export async function markCommunityJobsSeen(id: string, upTo: string): Promise<CommunitySeen> {
  return parseResponse(communitySeenSchema, await apiPost<unknown>(`/communities/${id}/jobs/seen`, { upTo }))
}

export async function uploadCommunityPicture(id: string, picture: Blob): Promise<Community> {
  return parseResponse(
    communityBodySchema,
    await apiPost<unknown>(`/communities/${id}/picture`, picture, {
      headers: { 'Content-Type': picture.type || 'image/jpeg' },
    }),
  ).community
}

export async function deleteCommunityPicture(id: string): Promise<Community> {
  return parseResponse(communityBodySchema, await apiDelete<unknown>(`/communities/${id}/picture`)).community
}

export async function fetchCommunity(id: string, signal?: AbortSignal): Promise<Community> {
  return parseResponse(communityBodySchema, await apiGet<unknown>(`/communities/${id}`, { signal })).community
}

export async function createCommunity(text: CommunityText): Promise<Community> {
  return parseResponse(communityBodySchema, await apiPost<unknown>('/communities', text)).community
}

export async function updateCommunity(id: string, changes: Partial<CommunityText> & { sharingPolicy?: SharingPolicy }): Promise<Community> {
  return parseResponse(communityBodySchema, await apiPatch<unknown>(`/communities/${id}`, changes)).community
}

export async function deleteCommunity(id: string): Promise<void> {
  await apiDelete<unknown>(`/communities/${id}`)
}

export async function resetInviteCode(id: string): Promise<void> {
  await apiPost<unknown>(`/communities/${id}/invite-code`)
}

export async function fetchInvite(code: string, signal?: AbortSignal): Promise<Invite> {
  return parseResponse(inviteSchema, await apiGet<unknown>(`/communities/invites/${code}`, { signal }))
}

export async function requestToJoin(code: string): Promise<Invite> {
  return parseResponse(inviteSchema, await apiPost<unknown>(`/communities/invites/${code}/requests`))
}

export async function fetchMembers(id: string, page: number, signal?: AbortSignal): Promise<MemberList> {
  return parseResponse(memberListSchema, await apiGet<unknown>(`/communities/${id}/members`, { params: { page }, signal }))
}

/** The first 50 requests, oldest first. Answering them brings up the next ones. */
export async function fetchJoinRequests(id: string, signal?: AbortSignal): Promise<JoinRequestList> {
  return parseResponse(joinRequestListSchema, await apiGet<unknown>(`/communities/${id}/requests`, { signal }))
}

export async function approveRequest(id: string, membershipId: string): Promise<void> {
  await apiPost<unknown>(`/communities/${id}/requests/${membershipId}/approve`)
}

export async function declineRequest(id: string, membershipId: string): Promise<void> {
  await apiDelete<unknown>(`/communities/${id}/requests/${membershipId}`)
}

/** Leaves a community, or withdraws a request to join it. */
export async function leaveCommunity(id: string): Promise<void> {
  await apiDelete<unknown>(`/communities/${id}/members/me`)
}

export async function setMemberRole(id: string, membershipId: string, role: 'MODERATOR' | 'MEMBER'): Promise<void> {
  await apiPatch<unknown>(`/communities/${id}/members/${membershipId}`, { role })
}

export async function removeMember(id: string, membershipId: string): Promise<void> {
  await apiDelete<unknown>(`/communities/${id}/members/${membershipId}`)
}

export async function transferAdmin(id: string, membershipId: string): Promise<void> {
  await apiPost<unknown>(`/communities/${id}/admin`, { membershipId })
}

export async function fetchCommunityJobs(id: string, params: ExploreParams, signal?: AbortSignal): Promise<JobList> {
  const body = await apiGet<unknown>(`/communities/${id}/jobs`, {
    params: { q: params.q || undefined, page: params.page, limit: EXPLORE_PAGE_SIZE },
    signal,
  })
  return parseResponse(jobListSchema, body)
}

export async function removeCommunityJob(id: string, jobId: string): Promise<void> {
  await apiDelete<unknown>(`/communities/${id}/jobs/${jobId}`)
}
