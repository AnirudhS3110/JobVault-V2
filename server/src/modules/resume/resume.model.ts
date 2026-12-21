import { model, Schema, type Types } from 'mongoose';
import { JOB_TYPES, type JobType } from '../job-preferences/job-preferences.model.js';

export const RESUME_STATUSES = ['QUEUED', 'PROCESSING', 'READY', 'FAILED'] as const;
export type ResumeStatus = (typeof RESUME_STATUSES)[number];

export const RESUME_ERROR_CODES = [
  'AI_KEY_MISSING',
  'AI_KEY_REJECTED',
  'RATE_LIMITED',
  'NOTHING_FOUND',
  'TIMEOUT',
  'READ_FAILED',
  'QUEUE_UNAVAILABLE',
] as const;
export type ResumeErrorCode = (typeof RESUME_ERROR_CODES)[number];

/** The draft read from the resume: the fields of job preferences without the timestamp. */
export interface ResumeDraft {
  roles: string[];
  skills: string[];
  experienceYears: number | null;
  summary: string | null;
  locations: string[];
  jobTypes: JobType[];
}

/** The encrypted PDF. Binary parts, opened only with the encryption secret and `resume:<userId>`. */
export interface ResumeFile {
  ciphertext: Buffer;
  iv: Buffer;
  authTag: Buffer;
}

/**
 * A user's PDF resume, stored encrypted, and the draft read from it. One per user, private to its
 * owner. The file is never loaded by ordinary queries (`select: false`).
 */
export interface IResume {
  userId: Types.ObjectId;
  file: ResumeFile;
  sizeBytes: number;
  uploadedAt: Date;
  /** A new UUID for every read; worker writes match on it so an old read never changes a new one. */
  readId: string;
  readRequestedAt: Date;
  status: ResumeStatus;
  draft: ResumeDraft | null;
  errorCode: ResumeErrorCode | null;
  createdAt: Date;
  updatedAt: Date;
}

export type ResumeDocument = IResume & { _id: Types.ObjectId };

const resumeFileSchema = new Schema<ResumeFile>(
  {
    ciphertext: { type: Buffer, required: true },
    iv: { type: Buffer, required: true },
    authTag: { type: Buffer, required: true },
  },
  { _id: false },
);

const resumeDraftSchema = new Schema<ResumeDraft>(
  {
    roles: { type: [String], default: [] },
    skills: { type: [String], default: [] },
    experienceYears: { type: Number, default: null },
    summary: { type: String, default: null },
    locations: { type: [String], default: [] },
    jobTypes: { type: [String], enum: JOB_TYPES, default: [] },
  },
  { _id: false },
);

const resumeSchema = new Schema<IResume>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    file: { type: resumeFileSchema, required: true, select: false },
    sizeBytes: { type: Number, required: true },
    uploadedAt: { type: Date, required: true },
    readId: { type: String, required: true, unique: true },
    readRequestedAt: { type: Date, required: true },
    status: { type: String, enum: RESUME_STATUSES, required: true, default: 'QUEUED' },
    draft: { type: resumeDraftSchema, default: null },
    errorCode: { type: String, enum: RESUME_ERROR_CODES, default: null },
  },
  { timestamps: true },
);

export const Resume = model<IResume>('Resume', resumeSchema);

/** One record per started read (upload or "read again"), only to count them: 10 in 24 hours. */
export interface IResumeRead {
  userId: Types.ObjectId;
  createdAt: Date;
}

export const RESUME_READ_TTL_SECONDS = 24 * 60 * 60;

const resumeReadSchema = new Schema<IResumeRead>({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  createdAt: { type: Date, required: true, default: () => new Date() },
});

// Cleanup only. The limit check filters createdAt itself, so a record awaiting TTL deletion
// never counts once it is 24 hours old.
resumeReadSchema.index({ createdAt: 1 }, { expireAfterSeconds: RESUME_READ_TTL_SECONDS });
resumeReadSchema.index({ userId: 1, createdAt: 1 });

export const ResumeRead = model<IResumeRead>('ResumeRead', resumeReadSchema);
