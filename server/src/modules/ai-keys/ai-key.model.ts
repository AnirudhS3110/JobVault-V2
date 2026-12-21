import { model, Schema, type Types } from 'mongoose';

export const AI_KEY_STATUSES = ['ACTIVE', 'REJECTED'] as const;
/** `REJECTED`: Google refused the key after it was saved. It is not used again until it is replaced. */
export type AiKeyStatus = (typeof AI_KEY_STATUSES)[number];

/**
 * A user's own Gemini API key, encrypted (utils/secret-box.ts, with the user id as context). Kept
 * apart from User, which is loaded on every request. Never return or log the encrypted fields.
 */
export interface IAiKey {
  userId: Types.ObjectId;
  ciphertext: string;
  iv: string;
  authTag: string;
  /** The only part of the key ever shown, so its owner can tell which one is saved. */
  lastFour: string;
  status: AiKeyStatus;
  savedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const aiKeySchema = new Schema<IAiKey>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    ciphertext: { type: String, required: true },
    iv: { type: String, required: true },
    authTag: { type: String, required: true },
    lastFour: { type: String, required: true },
    status: { type: String, enum: AI_KEY_STATUSES, required: true, default: 'ACTIVE' },
    savedAt: { type: Date, required: true },
  },
  { timestamps: true },
);

export const AiKey = model<IAiKey>('AiKey', aiKeySchema);
