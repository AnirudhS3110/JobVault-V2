import { model, Schema, type Types } from 'mongoose';
import { PICTURE_CONTENT_TYPES, type PictureContentType } from './community-picture.js';

export interface ICommunityPicture {
  communityId: Types.ObjectId;
  contentType: PictureContentType;
  data: Buffer;
}

const communityPictureSchema = new Schema<ICommunityPicture>({
  communityId: { type: Schema.Types.ObjectId, ref: 'Community', required: true },
  contentType: { type: String, enum: PICTURE_CONTENT_TYPES, required: true },
  data: { type: Buffer, required: true },
});

communityPictureSchema.index({ communityId: 1 });

export const CommunityPicture = model<ICommunityPicture>('CommunityPicture', communityPictureSchema);
