import { randomUUID } from 'node:crypto';
import { AiKey, type IAiKey } from '../ai-keys/ai-key.model.js';
import { AppError } from '../../utils/app-error.js';
import { createSecretBox, type SecretBox } from '../../utils/secret-box.js';
import { RESUME_ERROR_MESSAGES, RESUME_REQUEST_MESSAGES } from './resume.messages.js';
import {
  Resume,
  ResumeRead,
  type ResumeDraft,
  type ResumeDocument,
  type ResumeErrorCode,
  type ResumeStatus,
} from './resume.model.js';

/** The API's only way to reach the resume worker. The payload is the read id and nothing else. */
export interface ResumeQueue {
  enqueue(readId: string): Promise<void>;
}

export const MAX_RESUME_BYTES = 5 * 1024 * 1024;
export const MAX_RESUME_READS_PER_24_HOURS = 10;
export const RESUME_READ_WINDOW_MS = 24 * 60 * 60 * 1000;
/** A read not finished after this is reported as FAILED with TIMEOUT. */
export const RESUME_STALE_AFTER_MS = 5 * 60 * 1000;

const PDF_MAGIC = Buffer.from('%PDF-', 'ascii');
const UNFINISHED: readonly ResumeStatus[] = ['QUEUED', 'PROCESSING'];

export interface ResumeServiceOptions {
  /** `null` when no encryption secret: resumes cannot be uploaded or read. Removing still works. */
  encryptionSecret: string | null;
  /** `null` when Redis is not configured: resumes cannot be uploaded or read. Removing still works. */
  queue: ResumeQueue | null;
  now: () => Date;
}

export interface ResumeView {
  status: ResumeStatus;
  sizeBytes: number;
  uploadedAt: Date;
  draft: ResumeDraft | null;
  error: { code: ResumeErrorCode; message: string } | null;
}

export interface ResumeState {
  available: boolean;
  resume: ResumeView | null;
}

function decryptContext(userId: string): string {
  return `resume:${userId}`;
}

function isPdf(bytes: Buffer): boolean {
  return bytes.length >= PDF_MAGIC.length && bytes.subarray(0, PDF_MAGIC.length).equals(PDF_MAGIC);
}

function toDraftView(draft: ResumeDraft): ResumeDraft {
  return {
    roles: [...draft.roles],
    skills: [...draft.skills],
    experienceYears: draft.experienceYears,
    summary: draft.summary,
    locations: [...draft.locations],
    jobTypes: [...draft.jobTypes],
  };
}

/** Never includes the file, the read id, the user id or the encryption fields. */
function toView(resume: ResumeDocument): ResumeView {
  const errorCode = resume.status === 'FAILED' ? (resume.errorCode ?? 'READ_FAILED') : null;
  return {
    status: resume.status,
    sizeBytes: resume.sizeBytes,
    uploadedAt: resume.uploadedAt,
    draft: resume.status === 'READY' && resume.draft ? toDraftView(resume.draft) : null,
    error: errorCode
      ? { code: errorCode, message: RESUME_ERROR_MESSAGES[errorCode] }
      : null,
  };
}

export function createResumeService(options: ResumeServiceOptions) {
  const { queue, now } = options;
  const box: SecretBox | null =
    options.encryptionSecret === null ? null : createSecretBox(options.encryptionSecret);
  const available = box !== null && queue !== null;

  function requireAvailable(): { box: SecretBox; queue: ResumeQueue } {
    if (!box || !queue) {
      throw new AppError(503, 'RESUME_UNAVAILABLE', RESUME_REQUEST_MESSAGES.RESUME_UNAVAILABLE);
    }
    return { box, queue };
  }

  /** A read that never finished (worker down, crashed) must not block its owner forever. */
  async function failStaleReads(userId: string): Promise<void> {
    await Resume.updateMany(
      {
        userId,
        status: { $in: UNFINISHED },
        readRequestedAt: { $lt: new Date(now().getTime() - RESUME_STALE_AFTER_MS) },
      },
      { $set: { status: 'FAILED', draft: null, errorCode: 'TIMEOUT' } },
    );
  }

  /** A working key exists, is ACTIVE and can be decrypted on this server. */
  async function hasWorkingKey(userId: string): Promise<boolean> {
    if (!box) {
      return false;
    }
    const key = await AiKey.findOne({ userId, status: 'ACTIVE' }).lean<IAiKey>();
    if (!key) {
      return false;
    }
    try {
      box.open(key, userId);
      return true;
    } catch {
      return false;
    }
  }

  async function requireWorkingKey(userId: string): Promise<void> {
    if (!(await hasWorkingKey(userId))) {
      throw new AppError(409, 'AI_KEY_REQUIRED', RESUME_REQUEST_MESSAGES.AI_KEY_REQUIRED);
    }
  }

  async function enforceReadLimit(userId: string, at: Date): Promise<void> {
    const since = new Date(at.getTime() - RESUME_READ_WINDOW_MS);
    const count = await ResumeRead.countDocuments({ userId, createdAt: { $gt: since } });
    if (count >= MAX_RESUME_READS_PER_24_HOURS) {
      throw new AppError(429, 'RESUME_LIMIT_REACHED', RESUME_REQUEST_MESSAGES.RESUME_LIMIT_REACHED);
    }
  }

  async function recordStartedRead(userId: string, at: Date): Promise<void> {
    await ResumeRead.create({ userId, createdAt: at });
  }

  async function getResume(userId: string): Promise<ResumeState> {
    await failStaleReads(userId);
    const resume = await Resume.findOne({ userId }).lean<ResumeDocument>();
    return { available, resume: resume ? toView(resume) : null };
  }

  async function uploadResume(userId: string, bytes: Buffer): Promise<ResumeState> {
    const { box: activeBox, queue: activeQueue } = requireAvailable();

    if (!Buffer.isBuffer(bytes) || !isPdf(bytes)) {
      throw new AppError(400, 'RESUME_INVALID', RESUME_REQUEST_MESSAGES.RESUME_INVALID);
    }
    if (bytes.length > MAX_RESUME_BYTES) {
      throw new AppError(413, 'RESUME_TOO_LARGE', RESUME_REQUEST_MESSAGES.RESUME_TOO_LARGE);
    }

    await requireWorkingKey(userId);
    const at = now();
    await enforceReadLimit(userId, at);

    const readId = randomUUID();
    const sealed = activeBox.sealBytes(bytes, decryptContext(userId));
    // One atomic upsert: replacing the resume and starting a new read happen together.
    const stored = await Resume.findOneAndUpdate(
      { userId },
      {
        $set: {
          file: sealed,
          sizeBytes: bytes.length,
          uploadedAt: at,
          readId,
          readRequestedAt: at,
          status: 'QUEUED',
          draft: null,
          errorCode: null,
        },
      },
      { upsert: true, returnDocument: 'after', runValidators: true },
    ).lean<ResumeDocument>();
    if (!stored) {
      throw new Error('Resume missing after save');
    }

    await recordStartedRead(userId, at);

    try {
      await activeQueue.enqueue(readId);
    } catch {
      // The error can contain connection details; neither it nor its text is stored or returned.
      await Resume.updateOne(
        { userId, readId },
        { $set: { status: 'FAILED', draft: null, errorCode: 'QUEUE_UNAVAILABLE' } },
      );
      throw new AppError(503, 'RESUME_UNAVAILABLE', RESUME_REQUEST_MESSAGES.RESUME_UNAVAILABLE);
    }

    return { available: true, resume: toView(stored) };
  }

  async function readAgain(userId: string): Promise<ResumeState> {
    const { queue: activeQueue } = requireAvailable();

    await failStaleReads(userId);
    const existing = await Resume.findOne({ userId }).lean<ResumeDocument>();
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', RESUME_REQUEST_MESSAGES.NOT_FOUND);
    }
    if (UNFINISHED.includes(existing.status)) {
      throw new AppError(409, 'RESUME_BUSY', RESUME_REQUEST_MESSAGES.RESUME_BUSY);
    }

    await requireWorkingKey(userId);
    const at = now();
    await enforceReadLimit(userId, at);

    const readId = randomUUID();
    // Atomic claim: two simultaneous calls can start only one read.
    const claimed = await Resume.findOneAndUpdate(
      { userId, readId: existing.readId, status: { $in: ['READY', 'FAILED'] } },
      {
        $set: {
          readId,
          readRequestedAt: at,
          status: 'QUEUED',
          draft: null,
          errorCode: null,
        },
      },
      { returnDocument: 'after' },
    ).lean<ResumeDocument>();
    if (!claimed) {
      const current = await Resume.findOne({ userId }).lean<ResumeDocument>();
      if (!current) {
        throw new AppError(404, 'NOT_FOUND', RESUME_REQUEST_MESSAGES.NOT_FOUND);
      }
      throw new AppError(409, 'RESUME_BUSY', RESUME_REQUEST_MESSAGES.RESUME_BUSY);
    }

    await recordStartedRead(userId, at);

    try {
      await activeQueue.enqueue(readId);
    } catch {
      await Resume.updateOne(
        { userId, readId },
        { $set: { status: 'FAILED', draft: null, errorCode: 'QUEUE_UNAVAILABLE' } },
      );
      throw new AppError(503, 'RESUME_UNAVAILABLE', RESUME_REQUEST_MESSAGES.RESUME_UNAVAILABLE);
    }

    return { available: true, resume: toView(claimed) };
  }

  /** Clears the draft only. Works when there is no resume or no draft. */
  async function clearDraft(userId: string): Promise<void> {
    await Resume.updateOne({ userId }, { $set: { draft: null } });
  }

  /** Deletes the file and the draft, also while a read is running. Read records are kept. */
  async function deleteResume(userId: string): Promise<void> {
    await Resume.deleteOne({ userId });
  }

  return { isAvailable: () => available, getResume, uploadResume, readAgain, clearDraft, deleteResume };
}

export type ResumeService = ReturnType<typeof createResumeService>;
