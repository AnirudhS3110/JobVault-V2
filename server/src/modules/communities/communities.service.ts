import { randomBytes } from 'node:crypto';
import { Types } from 'mongoose';
import { AppError } from '../../utils/app-error.js';
import { User } from '../auth/user.model.js';
import {
  countNewCommunityJobs,
  latestJobsByCommunity,
  listJobsInCommunity,
  removeJobsFromCommunity,
  type CommunityJobListResult,
  type CommunityLatestJob,
} from '../jobs/jobs.service.js';
import type { ExploreQuery } from '../jobs/jobs.validation.js';
import type {
  CreateCommunityInput,
  MemberListQuery,
  UpdateCommunityInput,
} from './communities.validation.js';
import { canShare, roleOf, type CommunityRole } from './community-access.js';
import {
  CommunityMembership,
  type ICommunityMembership,
  type MembershipRole,
  type MembershipStatus,
} from './community-membership.model.js';
import type { PictureContentType } from './community-picture.js';
import { CommunityPicture } from './community-picture.model.js';
import { Community, type ICommunity, type SharingPolicy } from './community.model.js';

export const MAX_COMMUNITIES_PER_ADMIN = 20;

type LeanCommunity = ICommunity & { _id: Types.ObjectId };
type LeanMembership = ICommunityMembership & { _id: Types.ObjectId };

export interface CommunityView {
  id: string;
  name: string;
  description: string | null;
  sharingPolicy: SharingPolicy;
  role: CommunityRole;
  /** Whether the caller may put jobs in this community under its sharing policy. */
  canShare: boolean;
  /** The current picture id; null when there is no picture. */
  pictureVersion: string | null;
  /** The caller's effective seen time: the later of joining and their stored seen time. */
  jobsSeenAt: Date;
  /** Only in the communities list: the community's latest job, if any. */
  latestJob?: CommunityLatestJob | null;
  memberCount: number;
  createdAt: Date;
  /** Only for the admin and moderators. */
  pendingCount?: number;
  /** Only for the admin and moderators, and only when one community is read. */
  inviteCode?: string;
}

export interface PendingRequestView {
  community: { id: string; name: string };
  requestedAt: Date;
}

export interface InviteView {
  community: { name: string; description: string | null; memberCount: number };
  status: 'NONE' | MembershipStatus;
  /** Set only once the caller is a member, for a link into the community. */
  communityId: string | null;
}

interface PersonView {
  name: string;
  profilePicture: string | null;
}

/** Addressed by membership id. Never includes a user id or an email address. */
export interface MemberView {
  id: string;
  user: PersonView | null;
  role: CommunityRole;
  joinedAt: Date | null;
  isMe: boolean;
}

export interface JoinRequestView {
  id: string;
  user: PersonView | null;
  requestedAt: Date;
}

interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

interface Access {
  community: LeanCommunity;
  membership: LeanMembership;
  role: CommunityRole;
}

// --- access --------------------------------------------------------------------------------

function notFound(what = 'Community'): AppError {
  return new AppError(404, 'NOT_FOUND', `${what} not found`);
}

function forbidden(): AppError {
  return new AppError(403, 'FORBIDDEN', 'Your role in this community does not allow this');
}

function adminMustHandOver(): AppError {
  return new AppError(
    409,
    'ADMIN_CANNOT_LEAVE',
    'The admin must hand the community over to another member first',
  );
}

/** Outsiders and people whose request is still pending get 404, as if the community did not exist. */
async function requireMember(userId: string, communityId: string): Promise<Access> {
  const [community, membership] = await Promise.all([
    Community.findById(communityId).lean<LeanCommunity>(),
    CommunityMembership.findOne({ communityId, userId, status: 'ACTIVE' }).lean<LeanMembership>(),
  ]);
  if (!community || !membership) {
    throw notFound();
  }
  return { community, membership, role: roleOf(community, membership) };
}

async function requireModerator(userId: string, communityId: string): Promise<Access> {
  const access = await requireMember(userId, communityId);
  if (access.role === 'MEMBER') {
    throw forbidden();
  }
  return access;
}

async function requireAdmin(userId: string, communityId: string): Promise<Access> {
  const access = await requireMember(userId, communityId);
  if (access.role !== 'ADMIN') {
    throw forbidden();
  }
  return access;
}

// --- views ---------------------------------------------------------------------------------

interface MemberCounts {
  active: number;
  pending: number;
}

async function countMembers(communityIds: Types.ObjectId[]): Promise<Map<string, MemberCounts>> {
  const rows = await CommunityMembership.aggregate<{
    _id: { communityId: Types.ObjectId; status: MembershipStatus };
    count: number;
  }>([
    { $match: { communityId: { $in: communityIds } } },
    { $group: { _id: { communityId: '$communityId', status: '$status' }, count: { $sum: 1 } } },
  ]);

  const counts = new Map<string, MemberCounts>();
  for (const { _id, count } of rows) {
    const key = _id.communityId.toString();
    const entry = counts.get(key) ?? { active: 0, pending: 0 };
    entry[_id.status === 'ACTIVE' ? 'active' : 'pending'] = count;
    counts.set(key, entry);
  }
  return counts;
}

function effectiveJobsSeenAt(
  membership: Pick<ICommunityMembership, 'joinedAt' | 'createdAt' | 'jobsSeenAt'>,
): Date {
  const joined = membership.joinedAt ?? membership.createdAt;
  const seen = membership.jobsSeenAt;
  return seen && seen.getTime() > joined.getTime() ? seen : joined;
}

function toCommunityView(
  community: LeanCommunity,
  role: CommunityRole,
  counts: MemberCounts | undefined,
  membership: Pick<ICommunityMembership, 'joinedAt' | 'createdAt' | 'jobsSeenAt'>,
): CommunityView {
  const moderates = role !== 'MEMBER';
  return {
    id: community._id.toString(),
    name: community.name,
    description: community.description,
    sharingPolicy: community.sharingPolicy,
    role,
    canShare: canShare(role, community.sharingPolicy),
    pictureVersion: community.pictureId?.toString() ?? null,
    jobsSeenAt: effectiveJobsSeenAt(membership),
    memberCount: counts?.active ?? 0,
    createdAt: community.createdAt,
    ...(moderates && { pendingCount: counts?.pending ?? 0 }),
  };
}

async function toDetailView(
  community: LeanCommunity,
  role: CommunityRole,
  membership: Pick<ICommunityMembership, 'joinedAt' | 'createdAt' | 'jobsSeenAt'>,
): Promise<CommunityView> {
  const counts = await countMembers([community._id]);
  return {
    ...toCommunityView(community, role, counts.get(community._id.toString()), membership),
    ...(role !== 'MEMBER' && { inviteCode: community.inviteCode }),
  };
}

async function loadPeople(memberships: LeanMembership[]): Promise<Map<string, PersonView>> {
  const users = await User.find(
    { _id: { $in: memberships.map((membership) => membership.userId) } },
    'name profilePicture',
  ).lean();
  return new Map(
    users.map((user) => [
      user._id.toString(),
      { name: user.name, profilePicture: user.profilePicture },
    ]),
  );
}

async function listMemberships(
  communityId: string,
  status: MembershipStatus,
  { page, limit }: MemberListQuery,
): Promise<{ memberships: LeanMembership[]; pagination: Pagination }> {
  const filter = { communityId, status };
  const [memberships, total] = await Promise.all([
    CommunityMembership.find(filter)
      .sort({ createdAt: 1, _id: 1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean<LeanMembership[]>(),
    CommunityMembership.countDocuments(filter),
  ]);
  return { memberships, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
}

// --- communities ---------------------------------------------------------------------------

function newInviteCode(): string {
  return randomBytes(16).toString('base64url');
}

export async function createCommunity(
  userId: string,
  input: CreateCommunityInput,
): Promise<CommunityView> {
  if ((await Community.countDocuments({ adminId: userId })) >= MAX_COMMUNITIES_PER_ADMIN) {
    throw new AppError(
      409,
      'COMMUNITY_LIMIT_REACHED',
      `You can be the admin of at most ${MAX_COMMUNITIES_PER_ADMIN} communities`,
    );
  }

  // The membership first: if the second write fails, what is left is a membership of nothing,
  // which no query shows, and not a community that nobody can open.
  const communityId = new Types.ObjectId();
  const membership = await CommunityMembership.create({
    communityId,
    userId,
    role: 'MODERATOR',
    status: 'ACTIVE',
    joinedAt: new Date(),
  });
  const community = await Community.create({
    ...input,
    _id: communityId,
    adminId: userId,
    inviteCode: newInviteCode(),
  });
  return toDetailView(
    community.toObject<LeanCommunity>(),
    'ADMIN',
    membership.toObject<LeanMembership>(),
  );
}

/** The caller's communities by name, and the requests they are still waiting on. */
export async function listCommunities(
  userId: string,
): Promise<{ communities: CommunityView[]; pendingRequests: PendingRequestView[] }> {
  const memberships = await CommunityMembership.find({ userId }).lean<LeanMembership[]>();
  const ids = memberships.map((membership) => membership.communityId);
  const [found, counts] = await Promise.all([
    Community.find({ _id: { $in: ids } }).lean<LeanCommunity[]>(),
    countMembers(ids),
  ]);
  found.sort((a, b) => a.name.localeCompare(b.name));

  const byCommunity = new Map(memberships.map((m) => [m.communityId.toString(), m]));
  const activeIds = found.flatMap((community) => {
    const membership = byCommunity.get(community._id.toString());
    return membership?.status === 'ACTIVE' ? [community._id] : [];
  });
  const latestJobs = await latestJobsByCommunity(activeIds);
  const communities: CommunityView[] = [];
  const pendingRequests: PendingRequestView[] = [];
  for (const community of found) {
    const id = community._id.toString();
    const membership = byCommunity.get(id);
    if (membership?.status === 'ACTIVE') {
      communities.push({
        ...toCommunityView(community, roleOf(community, membership), counts.get(id), membership),
        latestJob: latestJobs.get(id) ?? null,
      });
    } else if (membership) {
      pendingRequests.push({
        community: { id, name: community.name },
        requestedAt: membership.createdAt,
      });
    }
  }
  return { communities, pendingRequests };
}

export async function getCommunity(userId: string, communityId: string): Promise<CommunityView> {
  const { community, role, membership } = await requireMember(userId, communityId);
  return toDetailView(community, role, membership);
}

export async function updateCommunity(
  userId: string,
  communityId: string,
  input: UpdateCommunityInput,
): Promise<CommunityView> {
  const access = await requireAdmin(userId, communityId);
  // The filter repeats the check, so a handover at the same moment cannot be bypassed.
  const updated = await Community.findOneAndUpdate(
    { _id: communityId, adminId: userId },
    { $set: input },
    { returnDocument: 'after', runValidators: true },
  ).lean<LeanCommunity>();
  if (!updated) {
    throw forbidden();
  }
  return toDetailView(updated, access.role, access.membership);
}

/**
 * Deletes a community for everyone. Its jobs are kept: they leave the community. The admin's own membership goes last: if a step fails, the
 * admin can still open the community and delete it again.
 */
export async function deleteCommunity(userId: string, communityId: string): Promise<void> {
  await requireAdmin(userId, communityId);
  await removeJobsFromCommunity(communityId);
  await CommunityMembership.deleteMany({ communityId, userId: { $ne: userId } });
  await CommunityPicture.deleteMany({ communityId });
  await Community.deleteOne({ _id: communityId });
  // Again, for a job shared while this ran.
  await removeJobsFromCommunity(communityId);
  await CommunityMembership.deleteMany({ communityId });
}

/** Replaces the invite code, so every link handed out before stops working. */
export async function resetInviteCode(
  userId: string,
  communityId: string,
): Promise<{ inviteCode: string }> {
  await requireModerator(userId, communityId);
  const inviteCode = newInviteCode();
  await Community.updateOne({ _id: communityId }, { $set: { inviteCode } });
  return { inviteCode };
}

// --- jobs ----------------------------------------------------------------------------------

export async function listCommunityJobs(
  userId: string,
  communityId: string,
  query: ExploreQuery,
): Promise<CommunityJobListResult> {
  await requireMember(userId, communityId);
  return listJobsInCommunity(userId, communityId, query);
}

/** Takes a job out of this community only. The job itself is not deleted. */
export async function removeCommunityJob(
  userId: string,
  communityId: string,
  jobId: string,
): Promise<void> {
  await requireModerator(userId, communityId);
  if ((await removeJobsFromCommunity(communityId, jobId)) === 0) {
    throw notFound('Job');
  }
}

// --- new jobs and seen times ----------------------------------------------------------------

export interface NewJobsSummary {
  total: number;
  communities: { id: string; count: number }[];
}

/** New jobs in every community the caller is an active member of, counted in one aggregation. */
export async function getNewJobs(userId: string): Promise<NewJobsSummary> {
  const memberships = await CommunityMembership.find({
    userId,
    status: 'ACTIVE',
  }).lean<LeanMembership[]>();
  if (memberships.length === 0) {
    return { total: 0, communities: [] };
  }
  const counts = await countNewCommunityJobs(
    userId,
    memberships.map((membership) => ({
      communityId: membership.communityId,
      since: effectiveJobsSeenAt(membership),
    })),
  );
  const communities = [...counts.entries()]
    .filter(([, count]) => count > 0)
    .map(([id, count]) => ({ id, count }))
    .sort((a, b) => a.id.localeCompare(b.id));
  return { total: communities.reduce((sum, item) => sum + item.count, 0), communities };
}

/** Moves the member's seen time forward to `upTo`, capped at now, in one atomic update. */
export async function markCommunityJobsSeen(
  userId: string,
  communityId: string,
  upTo: Date,
): Promise<{ jobsSeenAt: Date }> {
  const now = new Date();
  const capped = upTo.getTime() > now.getTime() ? now : upTo;
  const updated = await CommunityMembership.findOneAndUpdate(
    { communityId, userId, status: 'ACTIVE' },
    [
      {
        $set: {
          jobsSeenAt: {
            $let: {
              vars: {
                joined: { $ifNull: ['$joinedAt', '$createdAt'] },
                stored: '$jobsSeenAt',
              },
              in: {
                $let: {
                  vars: {
                    current: {
                      $cond: [
                        { $gt: [{ $ifNull: ['$$stored', '$$joined'] }, '$$joined'] },
                        '$$stored',
                        '$$joined',
                      ],
                    },
                  },
                  in: {
                    $cond: [
                      { $lt: ['$$current', { $literal: capped }] },
                      { $literal: capped },
                      '$$current',
                    ],
                  },
                },
              },
            },
          },
        },
      },
    ],
    { returnDocument: 'after', updatePipeline: true },
  ).lean<LeanMembership>();
  if (!updated) {
    throw notFound();
  }
  return { jobsSeenAt: effectiveJobsSeenAt(updated) };
}

// --- picture ---------------------------------------------------------------------------------

export async function uploadCommunityPicture(
  userId: string,
  communityId: string,
  picture: { contentType: PictureContentType; data: Buffer },
): Promise<CommunityView> {
  const access = await requireAdmin(userId, communityId);
  const created = await CommunityPicture.create({
    communityId: new Types.ObjectId(communityId),
    contentType: picture.contentType,
    data: picture.data,
  });
  const previous = await Community.findOneAndUpdate(
    { _id: communityId, adminId: userId },
    { $set: { pictureId: created._id } },
    { returnDocument: 'before' },
  ).lean<LeanCommunity>();
  if (!previous) {
    await CommunityPicture.deleteOne({ _id: created._id });
    throw forbidden();
  }
  if (previous.pictureId) {
    await CommunityPicture.deleteOne({ _id: previous.pictureId });
  }
  return toDetailView({ ...previous, pictureId: created._id }, access.role, access.membership);
}

export async function removeCommunityPicture(
  userId: string,
  communityId: string,
): Promise<CommunityView> {
  const access = await requireAdmin(userId, communityId);
  const previous = await Community.findOneAndUpdate(
    { _id: communityId, adminId: userId },
    { $set: { pictureId: null } },
    { returnDocument: 'before' },
  ).lean<LeanCommunity>();
  if (!previous) {
    throw forbidden();
  }
  if (previous.pictureId) {
    await CommunityPicture.deleteOne({ _id: previous.pictureId });
  }
  return toDetailView({ ...previous, pictureId: null }, access.role, access.membership);
}

export async function getCommunityPicture(
  userId: string,
  communityId: string,
): Promise<{ contentType: PictureContentType; data: Buffer }> {
  const { community } = await requireMember(userId, communityId);
  if (!community.pictureId) {
    throw notFound('Picture');
  }
  const picture = await CommunityPicture.findOne({
    _id: community.pictureId,
    communityId: community._id,
  });
  if (!picture) {
    throw notFound('Picture');
  }
  return { contentType: picture.contentType, data: Buffer.from(picture.data) };
}

// --- joining -------------------------------------------------------------------------------

async function findByInvite(code: string): Promise<LeanCommunity> {
  const community = await Community.findOne({ inviteCode: code }).lean<LeanCommunity>();
  if (!community) {
    throw notFound('Invite');
  }
  return community;
}

async function toInviteView(userId: string, community: LeanCommunity): Promise<InviteView> {
  const [membership, counts] = await Promise.all([
    CommunityMembership.findOne({ communityId: community._id, userId }).lean<LeanMembership>(),
    countMembers([community._id]),
  ]);
  const id = community._id.toString();
  return {
    community: {
      name: community.name,
      description: community.description,
      memberCount: counts.get(id)?.active ?? 0,
    },
    status: membership?.status ?? 'NONE',
    communityId: membership?.status === 'ACTIVE' ? id : null,
  };
}

/** What someone holding an invite link sees before joining: no members and no jobs. */
export async function getInvite(userId: string, code: string): Promise<InviteView> {
  return toInviteView(userId, await findByInvite(code));
}

function isDuplicateKeyError(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'code' in err && err.code === 11000;
}

/** Asks to join. Asking again, or asking as a member, changes nothing. */
export async function requestToJoin(userId: string, code: string): Promise<InviteView> {
  const community = await findByInvite(code);
  try {
    await CommunityMembership.updateOne(
      { communityId: community._id, userId },
      { $setOnInsert: { role: 'MEMBER', status: 'PENDING', joinedAt: null } },
      { upsert: true },
    );
  } catch (err) {
    // Two requests at once: the loser hits the unique index. The request exists.
    if (!isDuplicateKeyError(err)) {
      throw err;
    }
  }
  return toInviteView(userId, community);
}

export async function listJoinRequests(
  userId: string,
  communityId: string,
  query: MemberListQuery,
): Promise<{ requests: JoinRequestView[]; pagination: Pagination }> {
  await requireModerator(userId, communityId);
  const { memberships, pagination } = await listMemberships(communityId, 'PENDING', query);
  const people = await loadPeople(memberships);
  return {
    requests: memberships.map((membership) => ({
      id: membership._id.toString(),
      user: people.get(membership.userId.toString()) ?? null,
      requestedAt: membership.createdAt,
    })),
    pagination,
  };
}

export async function approveRequest(
  userId: string,
  communityId: string,
  membershipId: string,
): Promise<void> {
  await requireModerator(userId, communityId);
  const result = await CommunityMembership.updateOne(
    { _id: membershipId, communityId, status: 'PENDING' },
    { $set: { status: 'ACTIVE', joinedAt: new Date() } },
  );
  if (result.matchedCount === 0) {
    throw notFound('Request');
  }
}

/** Declining deletes the request; the person may ask again with a working link. */
export async function declineRequest(
  userId: string,
  communityId: string,
  membershipId: string,
): Promise<void> {
  await requireModerator(userId, communityId);
  const result = await CommunityMembership.deleteOne({
    _id: membershipId,
    communityId,
    status: 'PENDING',
  });
  if (result.deletedCount === 0) {
    throw notFound('Request');
  }
}

// --- members -------------------------------------------------------------------------------

export async function listMembers(
  userId: string,
  communityId: string,
  query: MemberListQuery,
): Promise<{ members: MemberView[]; pagination: Pagination }> {
  const { community } = await requireMember(userId, communityId);
  const { memberships, pagination } = await listMemberships(communityId, 'ACTIVE', query);
  const people = await loadPeople(memberships);
  return {
    members: memberships.map((membership) => ({
      id: membership._id.toString(),
      user: people.get(membership.userId.toString()) ?? null,
      role: roleOf(community, membership),
      joinedAt: membership.joinedAt,
      isMe: membership.userId.toString() === userId,
    })),
    pagination,
  };
}

async function findActiveMember(
  communityId: string,
  membershipId: string,
): Promise<LeanMembership> {
  const membership = await CommunityMembership.findOne({
    _id: membershipId,
    communityId,
    status: 'ACTIVE',
  }).lean<LeanMembership>();
  if (!membership) {
    throw notFound('Member');
  }
  return membership;
}

/**
 * Deletes a membership that is not the admin's. If the person was made admin while this ran, the
 * membership is put back, so a community never ends up with an admin who is not a member.
 */
async function deleteMembership(membership: LeanMembership): Promise<void> {
  await CommunityMembership.deleteOne({ _id: membership._id });
  const becameAdmin = await Community.exists({
    _id: membership.communityId,
    adminId: membership.userId,
  });
  if (becameAdmin) {
    await CommunityMembership.create(membership);
    throw adminMustHandOver();
  }
}

/** Leaves a community, or withdraws a request to join it. */
export async function leaveCommunity(userId: string, communityId: string): Promise<void> {
  const [community, membership] = await Promise.all([
    Community.findById(communityId).lean<LeanCommunity>(),
    CommunityMembership.findOne({ communityId, userId }).lean<LeanMembership>(),
  ]);
  if (!community || !membership) {
    throw notFound();
  }
  if (roleOf(community, membership) === 'ADMIN') {
    throw adminMustHandOver();
  }
  await deleteMembership(membership);
}

/** Moderators remove ordinary members; only the admin removes a moderator. */
export async function removeMember(
  userId: string,
  communityId: string,
  membershipId: string,
): Promise<void> {
  const { community, role } = await requireModerator(userId, communityId);
  const target = await findActiveMember(communityId, membershipId);
  const targetRole = roleOf(community, target);
  if (role !== 'ADMIN' && targetRole !== 'MEMBER') {
    throw forbidden();
  }
  if (targetRole === 'ADMIN') {
    throw adminMustHandOver();
  }
  await deleteMembership(target);
}

export async function setMemberRole(
  userId: string,
  communityId: string,
  membershipId: string,
  role: MembershipRole,
): Promise<void> {
  const { community } = await requireAdmin(userId, communityId);
  const target = await findActiveMember(communityId, membershipId);
  if (roleOf(community, target) === 'ADMIN') {
    throw adminMustHandOver();
  }
  await CommunityMembership.updateOne({ _id: target._id }, { $set: { role } });
}

/** Makes another member the admin. The caller stays as a moderator. */
export async function transferAdmin(
  userId: string,
  communityId: string,
  membershipId: string,
): Promise<CommunityView> {
  const { membership } = await requireAdmin(userId, communityId);
  const target = await findActiveMember(communityId, membershipId);

  // The caller may have been an ordinary member when the community was handed to them.
  await CommunityMembership.updateOne({ _id: membership._id }, { $set: { role: 'MODERATOR' } });
  const result = await Community.updateOne(
    { _id: communityId, adminId: userId },
    { $set: { adminId: target.userId } },
  );
  if (result.matchedCount === 0) {
    throw forbidden();
  }

  // The new admin may have left at the same moment: take the role back rather than leave it with them.
  if (!(await CommunityMembership.exists({ _id: target._id }))) {
    await Community.updateOne(
      { _id: communityId, adminId: target.userId },
      { $set: { adminId: userId } },
    );
    throw notFound('Member');
  }
  return getCommunity(userId, communityId);
}
