import { model, Schema, type Types } from 'mongoose';
import type { JobContent, PreferencesContent } from './matching.content.js';

export const MATCH_RUN_STATUSES = ['QUEUED', 'PROCESSING', 'COMPLETED', 'FAILED'] as const;
export type MatchRunStatus = (typeof MATCH_RUN_STATUSES)[number];

export const MATCH_ERROR_CODES = [
  'AI_KEY_MISSING',
  'AI_KEY_REJECTED',
  'RATE_LIMITED',
  'CANCELLED',
  'TIMEOUT',
  'SCORING_FAILED',
  'QUEUE_UNAVAILABLE',
] as const;
export type MatchErrorCode = (typeof MATCH_ERROR_CODES)[number];

export const MATCH_RUN_TTL_SECONDS = 24 * 60 * 60;
/** A run still waiting in the queue after this long has timed out. */
export const MATCH_QUEUED_TIMEOUT_MS = 30 * 60 * 1000;

/** A job's text as copied into a run: its id and content hash plus the exact fields sent to Gemini. */
export interface MatchRunJob extends JobContent {
  jobId: Types.ObjectId;
  contentHash: string;
}

/**
 * One request to score jobs for a user. The copies (`preferences`, `jobs`) are excluded from
 * ordinary queries and removed when the run ends.
 */
export interface IMatchRun {
  userId: Types.ObjectId;
  status: MatchRunStatus;
  /** True while QUEUED or PROCESSING; unset once the run ends. Partial unique index on it. */
  active?: boolean;
  preferencesHash: string;
  preferences: PreferencesContent | null;
  jobs: MatchRunJob[];
  consideredJobs: number;
  /** True once the quick read has chosen the jobs and `jobs` holds only those. */
  quickReadDone: boolean;
  totalJobs: number;
  scoredJobs: number;
  errorCode: MatchErrorCode | null;
  createdAt: Date;
  updatedAt: Date;
}

export type MatchRunDocument = IMatchRun & { _id: Types.ObjectId };

const preferencesCopySchema = new Schema<PreferencesContent>(
  {
    roles: { type: [String], default: [] },
    skills: { type: [String], default: [] },
    experienceYears: { type: Number, default: null },
    summary: { type: String, default: null },
    locations: { type: [String], default: [] },
    jobTypes: { type: [String], default: [] },
  },
  { _id: false },
);

const jobCopySchema = new Schema<MatchRunJob>(
  {
    jobId: { type: Schema.Types.ObjectId, ref: 'Job', required: true },
    contentHash: { type: String, required: true },
    title: { type: String, required: true },
    company: { type: String, required: true },
    description: { type: String, default: null },
    location: { type: String, default: null },
    employmentType: { type: String, default: null },
    experience: { type: String, default: null },
    salary: { type: String, default: null },
    internshipDuration: { type: String, default: null },
    skills: { type: [String], default: [] },
  },
  { _id: false },
);

const matchRunSchema = new Schema<IMatchRun>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    status: { type: String, enum: MATCH_RUN_STATUSES, required: true, default: 'QUEUED' },
    active: { type: Boolean },
    preferencesHash: { type: String, required: true },
    preferences: { type: preferencesCopySchema, default: null, select: false },
    jobs: { type: [jobCopySchema], default: [], select: false },
    consideredJobs: { type: Number, required: true, default: 0 },
    quickReadDone: { type: Boolean, default: false },
    totalJobs: { type: Number, required: true, default: 0 },
    scoredJobs: { type: Number, required: true, default: 0 },
    errorCode: { type: String, enum: MATCH_ERROR_CODES, default: null },
  },
  { timestamps: true },
);

// At most one unfinished run per user. The partial index only covers documents with active: true.
matchRunSchema.index(
  { userId: 1 },
  { unique: true, partialFilterExpression: { active: true } },
);
// Cleanup only; the 24-hour run limit and latest-run lookup filter createdAt themselves.
matchRunSchema.index({ createdAt: 1 }, { expireAfterSeconds: MATCH_RUN_TTL_SECONDS });
matchRunSchema.index({ userId: 1, createdAt: 1 });

export const MatchRun = model<IMatchRun>('MatchRun', matchRunSchema);
