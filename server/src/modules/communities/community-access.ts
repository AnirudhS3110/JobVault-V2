import type { Types } from 'mongoose';
import { AppError } from '../../utils/app-error.js';
import { CommunityMembership, type MembershipRole } from './community-membership.model.js';
import { Community, type ICommunity, type SharingPolicy } from './community.model.js';

// Who may see and share jobs in a community. Uses the models only, so the Jobs service can import it
// while the Communities service imports the Jobs service.

/** A person's role in a community, as the API shows it. */
export type CommunityRole = 'ADMIN' | MembershipRole;

export function roleOf(
  community: Pick<ICommunity, 'adminId'>,
  membership: { userId: Types.ObjectId; role: MembershipRole },
): CommunityRole {
  return community.adminId.equals(membership.userId) ? 'ADMIN' : membership.role;
}

export function canShare(role: CommunityRole, policy: SharingPolicy): boolean {
  return role !== 'MEMBER' || policy === 'EVERYONE';
}

/** The communities a person belongs to. A request that is still pending does not count. */
export async function activeCommunityIds(userId: string): Promise<Types.ObjectId[]> {
  const memberships = await CommunityMembership.find(
    { userId, status: 'ACTIVE' },
    'communityId',
  ).lean<{ communityId: Types.ObjectId }[]>();
  return memberships.map((membership) => membership.communityId);
}

/**
 * Throws unless the person may put jobs in every one of these communities. The answer is the same
 * for a community that does not exist, one they are not in, and one whose rule excludes them.
 */
export async function assertCanShare(userId: string, communityIds: string[]): Promise<void> {
  if (communityIds.length === 0) {
    return;
  }
  const [communities, memberships] = await Promise.all([
    Community.find({ _id: { $in: communityIds } }, 'adminId sharingPolicy').lean(),
    CommunityMembership.find({ userId, status: 'ACTIVE', communityId: { $in: communityIds } }).lean(),
  ]);

  const allowed = communityIds.every((id) => {
    const community = communities.find((item) => item._id.toString() === id);
    const membership = memberships.find((item) => item.communityId.toString() === id);
    return (
      community !== undefined &&
      membership !== undefined &&
      canShare(roleOf(community, membership), community.sharingPolicy)
    );
  });
  if (!allowed) {
    throw new AppError(
      403,
      'COMMUNITY_SHARING_NOT_ALLOWED',
      'You cannot share jobs in one or more of the chosen communities',
    );
  }
}
