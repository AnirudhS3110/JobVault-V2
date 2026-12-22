import { model, Schema, type Types } from 'mongoose';

/** The admin is `Community.adminId`; the stored role of the admin's own membership is not used. */
export const MEMBERSHIP_ROLES = ['MODERATOR', 'MEMBER'] as const;
export type MembershipRole = (typeof MEMBERSHIP_ROLES)[number];

/** `PENDING` is a request to join. It gives no access to anything in the community. */
export const MEMBERSHIP_STATUSES = ['PENDING', 'ACTIVE'] as const;
export type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];

export interface ICommunityMembership {
  communityId: Types.ObjectId;
  userId: Types.ObjectId;
  role: MembershipRole;
  status: MembershipStatus;
  joinedAt: Date | null;
  /** The job share time up to which the member has looked, or null before ever looking. */
  jobsSeenAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const communityMembershipSchema = new Schema<ICommunityMembership>(
  {
    communityId: { type: Schema.Types.ObjectId, ref: 'Community', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    role: { type: String, enum: MEMBERSHIP_ROLES, required: true, default: 'MEMBER' },
    status: { type: String, enum: MEMBERSHIP_STATUSES, required: true, default: 'PENDING' },
    joinedAt: { type: Date, default: null },
    jobsSeenAt: { type: Date, default: null },
  },
  { timestamps: true },
);

// One record per person and community, so repeated or simultaneous requests cannot create two.
communityMembershipSchema.index({ communityId: 1, userId: 1 }, { unique: true });
// "My communities".
communityMembershipSchema.index({ userId: 1, status: 1 });
// The members and the requests of one community, oldest first.
communityMembershipSchema.index({ communityId: 1, status: 1, createdAt: 1, _id: 1 });

export const CommunityMembership = model<ICommunityMembership>(
  'CommunityMembership',
  communityMembershipSchema,
);
