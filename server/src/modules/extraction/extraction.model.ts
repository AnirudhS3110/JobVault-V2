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

/** Posts sent from the browser extension wait for reading up to 30 days, but at most 50 a day. */
export const EXTENSION_TASK_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** A queued extension post waiting longer than this is reported as timed out. */
export const MAX_QUEUE_WAIT_MS = 2 * 60 * 60 * 1000;

export const EXTRACTION_ORIGINS = ['LINK', 'EXTENSION'] as const;
export type ExtractionOrigin = (typeof EXTRACTION_ORIGINS)[number];

export const EXTRACTION_AUDIENCES = ['PUBLIC', 'LIMITED', 'UNKNOWN'] as const;
export type ExtractionAudience = (typeof EXTRACTION_AUDIENCES)[number];

export const CAPTURED_POST_KINDS = ['POST', 'JOB', 'PAGE'] as const;
export type CapturedPostKind = (typeof CAPTURED_POST_KINDS)[number];

/** Text and facts the browser extension sent from the page, kept until reading succeeds. */
export interface ICapturedPost {
  kind: CapturedPostKind;
  text: string;
  cutOff: boolean;
  author: string | null;
  title: string | null;
  company: string | null;
  location: string | null;
}

/**
 * A background URL extraction. It holds a draft for the user to review; a Job exists only after
 * the user confirms (`jobId`). Never store API keys, cookies or raw page content here, with one
 * exception: `captured.text`, the post text the browser extension sends, which is cleared when
 * reading succeeds.
 */
export interface IExtractionTask {
  userId: Types.ObjectId;
  /** Old documents have no origin; every query treats a missing origin as LINK. */
  origin: ExtractionOrigin;
  sourceUrl: string | null;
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
  /** What the extension read from the post, for reading or trying again. */
  captured: ICapturedPost | null;
  /** Who could see the post on LinkedIn. */
  audience: ExtractionAudience;
  /** Set by Remove; the task is hidden, not deleted, so the daily limit cannot be reset. */
  dismissedAt: Date | null;
  /** When the task was last put in the queue. */
  queuedAt: Date;
  /** When the worker started reading it. */
  startedAt: Date | null;
  /** Always set. Enforced by the application on every read; the TTL index only cleans up. */
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export type ExtractionTaskDocument = HydratedDocument<IExtractionTask>;

const capturedPostSchema = new Schema<ICapturedPost>(
  {
    kind: { type: String, enum: CAPTURED_POST_KINDS, required: true },
    text: { type: String, default: '' },
    cutOff: { type: Boolean, default: false },
    author: { type: String, default: null },
    title: { type: String, default: null },
    company: { type: String, default: null },
    location: { type: String, default: null },
  },
  { _id: false },
);

const extractionTaskSchema = new Schema<IExtractionTask>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    origin: { type: String, enum: EXTRACTION_ORIGINS, required: true, default: 'LINK' },
    sourceUrl: {
      type: String,
      trim: true,
      default: null,
      required: function (this: IExtractionTask): boolean {
        return this.origin !== 'EXTENSION';
      },
    },
    finalUrl: { type: String, default: null },
    status: { type: String, enum: EXTRACTION_STATUSES, required: true, default: 'QUEUED' },
    stage: { type: String, enum: EXTRACTION_STAGES, required: true, default: 'QUEUED' },
    extractedData: { type: Schema.Types.Mixed, default: null },
    errorCode: { type: String, enum: EXTRACTION_ERROR_CODES, default: null },
    errorMessage: { type: String, default: null },
    jobId: { type: Schema.Types.ObjectId, ref: 'Job', default: null },
    captured: { type: capturedPostSchema, default: null },
    audience: { type: String, enum: EXTRACTION_AUDIENCES, default: 'UNKNOWN' },
    dismissedAt: { type: Date, default: null },
    queuedAt: { type: Date, default: () => new Date() },
    startedAt: { type: Date, default: null },
    expiresAt: {
      type: Date,
      required: true,
      default: function (this: IExtractionTask) {
        const ttl = this.origin === 'EXTENSION' ? EXTENSION_TASK_TTL_MS : EXTRACTION_TASK_TTL_MS;
        return new Date(Date.now() + ttl);
      },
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
