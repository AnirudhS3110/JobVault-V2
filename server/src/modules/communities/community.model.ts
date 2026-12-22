import { model, Schema, type Types } from 'mongoose';

/** Who may put jobs in a community: every member, or only its admin and moderators. */
export const SHARING_POLICIES = ['EVERYONE', 'MODERATORS'] as const;
export type SharingPolicy = (typeof SHARING_POLICIES)[number];

export interface ICommunity {
  name: string;
  description: string | null;
  /**
   * The one admin. Kept here and not as a membership role, so handing over is a single atomic
   * update and there can never be two admins or none.
   */
  adminId: Types.ObjectId;
  sharingPolicy: SharingPolicy;
  /** The secret part of the invite link. Shown only to the admin and moderators. */
  inviteCode: string;
  /** The current picture, whose string form is the picture version. */
  pictureId: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const communitySchema = new Schema<ICommunity>(
  {
    name: { type: String, required: true, trim: true },
    description: { type: String, default: null },
    adminId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    sharingPolicy: { type: String, enum: SHARING_POLICIES, required: true, default: 'EVERYONE' },
    inviteCode: { type: String, required: true, unique: true },
    pictureId: { type: Schema.Types.ObjectId, ref: 'CommunityPicture', default: null },
  },
  { timestamps: true },
);

export const Community = model<ICommunity>('Community', communitySchema);
