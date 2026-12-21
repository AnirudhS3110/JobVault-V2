import type { HydratedDocument } from 'mongoose';
import type { UserKeyReader } from '../ai-keys/user-key.reader.js';
import { createGeminiRunner, type GeminiFailureReason } from '../ai/gemini.runner.js';
import type { GeminiTransport } from '../ai/gemini.types.js';
import { createSecretBox } from '../../utils/secret-box.js';
import {
  cleanDraft,
  hasUsefulDraft,
  RESUME_MAX_OUTPUT_TOKENS,
  RESUME_PROMPT,
  resumeAnswerSchema,
} from './resume.draft.js';
import {
  Resume,
  type IResume,
  type ResumeErrorCode,
} from './resume.model.js';

/*
 * BOUNDARY (docs/DECISIONS.md J3, AC4): this file runs in the worker process. It may touch MongoDB
 * only through Resume, and only its `status`, `draft` and `errorCode` (always matching `readId`),
 * plus its owner's AiKey through `readKey` (user-key.reader.ts), which may mark a refused key
 * REJECTED. It must never import or use Job, Application or JobPreferences: a Job is created and
 * preferences are saved only by the API. ESLint enforces the imports, and tests assert that no
 * JobPreferences record ever appears.
 */

/** Limits per read from docs/MATCHING_PLAN.md stage 3. */
export const RESUME_MAX_CALLS = 4;
export const RESUME_CALL_TIMEOUT_MS = 60_000;
export const RESUME_TOTAL_BUDGET_MS = 90_000;

export interface ResumeLogEvent {
  readId: string;
  /** Safe outcome or event name only: never the file, draft, key or model answer. */
  outcome: string;
}

export interface ResumeProcessorDeps {
  encryptionSecret: string;
  /** Models in order of preference. */
  models: readonly string[];
  readKey: UserKeyReader;
  /** A transport for one user's key; the key stays inside its closure. */
  createTransport: (apiKey: string) => GeminiTransport;
  now?: () => Date;
  log?: (event: ResumeLogEvent) => void;
}

export interface ResumeProcessOptions {
  /** 1-based BullMQ attempt number, and how many attempts it will make in total. */
  attempt: number;
  maxAttempts: number;
}

function failureCode(reason: GeminiFailureReason): ResumeErrorCode {
  switch (reason) {
    case 'AUTH':
      return 'AI_KEY_REJECTED';
    case 'RATE_LIMIT':
      return 'RATE_LIMITED';
    case 'FAILED':
    case 'NOT_CONFIGURED':
      return 'READ_FAILED';
  }
}

/**
 * Expected failures end as FAILED without throwing. Only unexpected faults (for example the
 * database being down) are rethrown so BullMQ retries; on the last attempt they end as READ_FAILED.
 */
export async function processResumeRead(
  readId: string,
  deps: ResumeProcessorDeps,
  options: ResumeProcessOptions = { attempt: 1, maxAttempts: 1 },
): Promise<void> {
  const clock = deps.now ?? (() => new Date());
  const log = deps.log ?? (() => undefined);
  const box = createSecretBox(deps.encryptionSecret);

  async function fail(code: ResumeErrorCode): Promise<void> {
    log({ readId, outcome: `FAILED:${code}` });
    await Resume.updateOne(
      { readId, status: 'PROCESSING' },
      { $set: { status: 'FAILED', draft: null, errorCode: code } },
    );
  }

  let resume: HydratedDocument<IResume> | null;
  try {
    // Claim: QUEUED normally, or PROCESSING when an earlier try did not finish. The attempt number
    // cannot tell the two apart: BullMQ does not count a try that ended with the worker crashing.
    // Every later write filters on the same readId, so a replaced, re-read or deleted resume is untouched.
    // Not `.lean()`: a hydrated document gives Node Buffers for the binary file parts.
    resume = await Resume.findOneAndUpdate(
      { readId, status: { $in: ['QUEUED', 'PROCESSING'] } },
      { $set: { status: 'PROCESSING' } },
      { returnDocument: 'after' },
    ).select('+file');
  } catch (error) {
    await handleUnexpected(error, readId, options, log);
    return;
  }
  if (!resume) {
    return;
  }

  const ownerId = resume.userId.toString();

  try {
    let pdf: Buffer;
    try {
      pdf = box.openBytes(resume.file, `resume:${ownerId}`);
    } catch {
      await fail('READ_FAILED');
      return;
    }

    const access = await deps.readKey(ownerId);
    if (!access) {
      await fail('AI_KEY_MISSING');
      return;
    }

    // If the resume was deleted, replaced or re-read meanwhile, stop before asking Gemini.
    const stillCurrent = await Resume.exists({ readId, status: 'PROCESSING' });
    if (!stillCurrent) {
      log({ readId, outcome: 'SKIPPED' });
      return;
    }

    // A new runner for every read: a runner remembers refusals for one key only.
    const runner = createGeminiRunner({
      transport: deps.createTransport(access.apiKey),
      models: deps.models,
      now: () => clock().getTime(),
      onEvent: (event) => log({ readId, outcome: `gemini:${event.type}` }),
    });
    const result = await runner.run({
      prompt: RESUME_PROMPT,
      schema: resumeAnswerSchema,
      maxOutputTokens: RESUME_MAX_OUTPUT_TOKENS,
      file: { mimeType: 'application/pdf', data: pdf },
      limits: {
        maxCalls: RESUME_MAX_CALLS,
        callTimeoutMs: RESUME_CALL_TIMEOUT_MS,
        totalBudgetMs: RESUME_TOTAL_BUDGET_MS,
      },
    });

    if (!result.ok) {
      if (result.reason === 'AUTH') {
        await access.markRejected();
      }
      await fail(failureCode(result.reason));
      return;
    }

    const draft = cleanDraft(result.value);
    if (!hasUsefulDraft(draft)) {
      await fail('NOTHING_FOUND');
      return;
    }

    await Resume.updateOne(
      { readId, status: 'PROCESSING' },
      { $set: { status: 'READY', draft, errorCode: null } },
    );
    log({ readId, outcome: 'READY' });
  } catch (error) {
    await handleUnexpected(error, readId, options, log);
  }
}

async function handleUnexpected(
  error: unknown,
  readId: string,
  options: ResumeProcessOptions,
  log: (event: ResumeLogEvent) => void,
): Promise<void> {
  if (options.attempt < options.maxAttempts) {
    throw error;
  }
  try {
    await Resume.updateOne(
      { readId, status: { $in: ['QUEUED', 'PROCESSING'] } },
      { $set: { status: 'FAILED', draft: null, errorCode: 'READ_FAILED' } },
    );
  } catch {
    // The database is still down: nothing was recorded, and the raw error is never exposed.
    throw error;
  }
  log({ readId, outcome: 'FAILED:READ_FAILED' });
}
