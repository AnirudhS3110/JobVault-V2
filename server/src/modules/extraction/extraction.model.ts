import { model, Schema, type HydratedDocument, type Types } from 'mongoose';

export const EXTRACTION_STATUSES = ['QUEUED', 'PROCESSING', 'COMPLETED', 'FAILED'] as const;
export type ExtractionStatus = (typeof EXTRACTION_STATUSES)[number];

/** Coarse steps from docs/ARCHITECTURE.md §5. There is deliberately no percentage progress. */
export const EXTRACTION_STAGES = [
  'QUEUED',
  'URL_VALIDATED',
  'OPENING_PAGE',
  'EXTRACTING_METADATA',
  'NORMALIZING',
  'COMPLETED',
  'FAILED',
] as const;
export type ExtractionStage = (typeof EXTRACTION_STAGES)[number];

/** Why a task failed. The user-facing message for each is a fixed sentence, never a raw error. */
export const EXTRACTION_ERROR_CODES = [
  'SITE_RESTRICTED',
  'ACCESS_RESTRICTED',
  'URL_BLOCKED',
  'PAGE_TIMEOUT',
  'NAVIGATION_FAILED',
  'UNSUPPORTED_CONTENT',
  /** The page lists several jobs and none of them is its subject. */
  'JOB_LIST',
  /** No job was found on the page. */
  'NOTHING_EXTRACTED',
  /** The owner has no usable Gemini key any more. */
  'AI_KEY_MISSING',
  /** Google refused the owner's key while the page was being read. */
  'AI_KEY_REJECTED',
  'RATE_LIMITED',
  'AI_UNAVAILABLE',
  'TASK_TIMEOUT',
  'WORKER_ERROR',
  'QUEUE_UNAVAILABLE',
] as const;
export type ExtractionErrorCode = (typeof EXTRACTION_ERROR_CODES)[number];

/** Results are temporary: a task, and its draft data, expires 24 hours after it is created. */
export const EXTRACTION_TASK_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * A background URL extraction. It holds a draft for the user to review; a Job exists only after
 * the user confirms (`jobId`). Never store API keys, cookies or raw page content here.
 */
export interface IExtractionTask {
  userId: Types.ObjectId;
  sourceUrl: string;
  /** The URL after redirects, once the page has been opened. */
  finalUrl: string | null;
  status: ExtractionStatus;
  stage: ExtractionStage;
  /** Validated by Zod before it is written; every value the page did not state is null. */
  extractedData: Record<string, unknown> | null;
  errorCode: ExtractionErrorCode | null;
  /** A fixed, user-safe sentence for `errorCode`. */
  errorMessage: string | null;
  /** Set when the user confirms the draft and the Job is created. */
  jobId: Types.ObjectId | null;
  /** Always set. Enforced by the application on every read; the TTL index only cleans up. */
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export type ExtractionTaskDocument = HydratedDocument<IExtractionTask>;

const extractionTaskSchema = new Schema<IExtractionTask>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    sourceUrl: { type: String, required: true, trim: true },
    finalUrl: { type: String, default: null },
    status: { type: String, enum: EXTRACTION_STATUSES, required: true, default: 'QUEUED' },
    stage: { type: String, enum: EXTRACTION_STAGES, required: true, default: 'QUEUED' },
    extractedData: { type: Schema.Types.Mixed, default: null },
    errorCode: { type: String, enum: EXTRACTION_ERROR_CODES, default: null },
    errorMessage: { type: String, default: null },
    jobId: { type: Schema.Types.ObjectId, ref: 'Job', default: null },
    expiresAt: {
      type: Date,
      required: true,
      default: () => new Date(Date.now() + EXTRACTION_TASK_TTL_MS),
    },
  },
  { timestamps: true },
);

// Cleanup only. MongoDB removes expired documents asynchronously, so reads and the confirm
// step still check `expiresAt` themselves.
extractionTaskSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
// One user's tasks, newest first: the active-task limit, the daily cap and the same-URL check.
extractionTaskSchema.index({ userId: 1, createdAt: -1 });

export const ExtractionTask = model<IExtractionTask>('ExtractionTask', extractionTaskSchema);
