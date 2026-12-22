import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { applicationKeys } from '@/features/applications/applications-api'
import { contactKeys } from '@/features/contacts/contacts-api'
import {
  communityKeys,
  fetchCommunities,
  fetchCommunity,
  fetchCommunityJobs,
  fetchInvite,
  fetchJoinRequests,
  fetchMembers,
  fetchNewJobs,
} from '@/features/communities/communities-api'
import { ACTION_FAILED } from '@/features/communities/communities-copy'
import { isJobId, jobKeys, type ExploreParams } from '@/features/jobs/jobs-api'
import { describeError } from '@/lib/describe-error'

/** Community ids have the same form as job ids; anything else is never requested. */
export const isCommunityId = isJobId

/** Counts and lists refresh every 30 s while the page is visible, and on returning to it. */
const LIVE_QUERY = {
  refetchInterval: 30_000,
  refetchOnWindowFocus: true,
  staleTime: 0,
} as const

/** `live` keeps the list fresh while it is on screen; a form that only picks a community does not need it. */
export function useCommunities({ live = false }: { live?: boolean } = {}) {
  return useQuery({
    queryKey: communityKeys.list,
    queryFn: ({ signal }) => fetchCommunities(signal),
    ...(live && LIVE_QUERY),
  })
}

/** The new-job count for the sidebar and every community row. */
export function useNewJobs() {
  return useQuery({ queryKey: communityKeys.newJobs, queryFn: ({ signal }) => fetchNewJobs(signal), ...LIVE_QUERY })
}

export function useCommunity(id: string) {
  return useQuery({
    queryKey: communityKeys.detail(id),
    queryFn: ({ signal }) => fetchCommunity(id, signal),
    enabled: isCommunityId(id),
  })
}

/** One page of the jobs shared in a community. The previous page stays on screen while the next one loads. */
export function useCommunityJobs(id: string, params: ExploreParams) {
  return useQuery({
    queryKey: communityKeys.jobs(id, params),
    queryFn: ({ signal }) => fetchCommunityJobs(id, params, signal),
    placeholderData: keepPreviousData,
    ...LIVE_QUERY,
  })
}

export function useMembers(id: string, page: number) {
  return useQuery({
    queryKey: communityKeys.members(id, page),
    queryFn: ({ signal }) => fetchMembers(id, page, signal),
    placeholderData: keepPreviousData,
  })
}

export function useJoinRequests(id: string) {
  return useQuery({ queryKey: communityKeys.requests(id), queryFn: ({ signal }) => fetchJoinRequests(id, signal) })
}

/** `code` must already look like an invite code. Always asked again on a visit: the answer changes when someone approves. */
export function useInvite(code: string, enabled: boolean) {
  return useQuery({
    queryKey: communityKeys.invite(code),
    queryFn: ({ signal }) => fetchInvite(code, signal),
    enabled,
    staleTime: 0,
  })
}

interface CommunityActionOptions {
  /** What the toast says when it worked; nothing when the page itself shows it. */
  success?: string
  failure?: string
}

/**
 * Any change to a community. Not optimistic: the answer may be a refusal. Afterwards the communities, the jobs and the
 * tracker are reloaded, because membership decides which jobs a person can see.
 */
export function useCommunityAction<Result, Input = void>(
  action: (input: Input) => Promise<Result>,
  { success, failure = ACTION_FAILED }: CommunityActionOptions = {},
) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: action,
    onSuccess: () => {
      if (success) toast.success(success)
    },
    onError: (error) => {
      toast.error(failure, { description: describeError(error) })
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: communityKeys.all })
      void queryClient.invalidateQueries({ queryKey: jobKeys.all })
      void queryClient.invalidateQueries({ queryKey: contactKeys.all })
      void queryClient.invalidateQueries({ queryKey: applicationKeys.all })
    },
  })
}
