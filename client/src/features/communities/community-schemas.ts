import { z } from 'zod'
import { paginationSchema } from '@/types/pagination'

// The objects of docs/API.md "Communities", checked at run time like every other response.

export const COMMUNITY_ROLES = ['ADMIN', 'MODERATOR', 'MEMBER'] as const
export type CommunityRole = (typeof COMMUNITY_ROLES)[number]

/** Who may put jobs in a community. */
export const SHARING_POLICIES = ['EVERYONE', 'MODERATORS'] as const
export type SharingPolicy = (typeof SHARING_POLICIES)[number]

/** The newest job shared in a community, only in the communities list. */
const latestJobSchema = z.object({
  title: z.string(),
  company: z.string(),
  sharedAt: z.string(),
})
export type LatestJob = z.infer<typeof latestJobSchema>

export const communitySchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  sharingPolicy: z.enum(SHARING_POLICIES),
  /** The caller's own role. */
  role: z.enum(COMMUNITY_ROLES),
  canShare: z.boolean(),
  memberCount: z.number(),
  /** Only for the admin and moderators; `inviteCode` only when one community is read. */
  pendingCount: z.number().optional(),
  inviteCode: z.string().optional(),
  /** Changes with each new picture; used as the picture's `?v=`. */
  pictureVersion: z.string().nullable(),
  /** The caller's effective seen time for this community. */
  jobsSeenAt: z.string(),
  /** Only `GET /api/communities` sends it; a missing value is treated as none. */
  latestJob: latestJobSchema.nullable().default(null),
})
export type Community = z.infer<typeof communitySchema>

export const communityBodySchema = z.object({ community: communitySchema })

export const communityListSchema = z.object({
  communities: z.array(communitySchema),
  pendingRequests: z.array(z.object({ community: z.object({ id: z.string(), name: z.string() }), requestedAt: z.string() })),
})
export type CommunityList = z.infer<typeof communityListSchema>

/** `data` of `GET /api/communities/new-jobs`: only communities with new jobs are listed. */
export const newJobsSchema = z.object({
  total: z.number(),
  communities: z.array(z.object({ id: z.string(), count: z.number() })),
})
export type NewJobs = z.infer<typeof newJobsSchema>

/** `data` of `POST /api/communities/:id/jobs/seen`. */
export const communitySeenSchema = z.object({ jobsSeenAt: z.string() })
export type CommunitySeen = z.infer<typeof communitySeenSchema>

export const inviteSchema = z.object({
  community: z.object({ name: z.string(), description: z.string().nullable(), memberCount: z.number() }),
  status: z.enum(['NONE', 'PENDING', 'ACTIVE']),
  communityId: z.string().nullable(),
})
export type Invite = z.infer<typeof inviteSchema>

/** `null` when the account no longer exists. */
const personSchema = z.object({ name: z.string(), profilePicture: z.string().nullable() }).nullable()

const memberSchema = z.object({
  id: z.string(),
  user: personSchema,
  role: z.enum(COMMUNITY_ROLES),
  joinedAt: z.string().nullable(),
  isMe: z.boolean(),
})
export type Member = z.infer<typeof memberSchema>
export const memberListSchema = z.object({ members: z.array(memberSchema), pagination: paginationSchema })
export type MemberList = z.infer<typeof memberListSchema>

const joinRequestSchema = z.object({ id: z.string(), user: personSchema, requestedAt: z.string() })
export type JoinRequest = z.infer<typeof joinRequestSchema>
export const joinRequestListSchema = z.object({ requests: z.array(joinRequestSchema), pagination: paginationSchema })
export type JoinRequestList = z.infer<typeof joinRequestListSchema>
