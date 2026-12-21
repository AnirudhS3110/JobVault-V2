import type { UserKeyReader } from '../ai-keys/user-key.reader.js';
import { createGeminiRunner } from '../ai/gemini.runner.js';
import type { GeminiTransport } from '../ai/gemini.types.js';
import { JobMatch, type JobMatchDocument } from './job-match.model.js';
import {
  MATCH_QUEUED_TIMEOUT_MS,
  MatchRun,
  type MatchErrorCode,
  type MatchRunDocument,
  type MatchRunJob,
} from './match-run.model.js';
import type { JobContent } from './matching.content.js';
import {
  buildMatchingPrompt,
  cleanMatchingAnswer,
  matchingAnswerSchema,
  MATCHING_MAX_OUTPUT_TOKENS,
} from './matching.prompt.js';
import {
  chooseQuickReadJobs,
  cleanQuickReadAnswer,
  planQuickReadRequests,
  QUICK_READ_MAX_OUTPUT_TOKENS,
  quickReadAnswerSchema,
  type QuickReadRating,
} from './matching.quick-read.js';
import { scoreMatchRequirements } from './matching.score.js';

/*
 * BOUNDARY (docs/DECISIONS.md J3, AC5): this file runs in the worker process. It may touch MongoDB
 * only through MatchRun (read the copies, write progress, status, active and errorCode, and remove
 * the copies) and JobMatch (write and delete matches), plus its owner's AiKey through `readKey`
 * (user-key.reader.ts), which may mark a refused key REJECTED. It never imports or uses Job,
 * Application or JobPreferences. ESLint enforces the imports.
 */

/** Limits per batch from docs/MATCHING_PLAN.md stage 4. The quick read uses the same per request. */
export const MATCHING_BATCH_SIZE = 5;
export const MATCHING_BATCH_MAX_CALLS = 4;
export const MATCHING_BATCH_CALL_TIMEOUT_MS = 45_000;
export const MATCHING_BATCH_TOTAL_BUDGET_MS = 90_000;

export interface MatchingLogEvent {
  runId: string;
  /** Safe outcome or event name only: never job text, preferences, key or model output. */
  outcome: string;
}

export interface MatchingProcessorDeps {
  /** Models in order of preference. */
  models: readonly string[];
  readKey: UserKeyReader;
  /** A transport for one user's key; the key stays inside its closure. */
  createTransport: (apiKey: string) => GeminiTransport;
  now?: () => Date;
  log?: (event: MatchingLogEvent) => void;
}

export interface MatchingProcessOptions {
  /** 1-based BullMQ attempt number, and how many attempts it will make in total. */
  attempt: number;
  maxAttempts: number;
}

function contentOf(job: MatchRunJob): JobContent {
  return {
    title: job.title,
    company: job.company,
    description: job.description,
    location: job.location,
    employmentType: job.employmentType,
    experience: job.experience,
    salary: job.salary,
    internshipDuration: job.internshipDuration,
    skills: [...job.skills],
  };
}

/**
 * Expected failures end as FAILED or COMPLETED (incomplete) without throwing. Only unexpected
 * faults (for example the database being down) are rethrown so BullMQ retries; on the last
 * attempt they end the run with SCORING_FAILED.
 */
export async function processMatchRun(
  runId: string,
  deps: MatchingProcessorDeps,
  options: MatchingProcessOptions = { attempt: 1, maxAttempts: 1 },
): Promise<void> {
  const clock = deps.now ?? (() => new Date());
  const log = deps.log ?? (() => undefined);

  let run: MatchRunDocument | null;
  try {
    // Claim: QUEUED normally, or PROCESSING when an earlier try did not finish. BullMQ still
    // calls a retry after a worker crash attempt 1, so the status, not the attempt number, says
    // whether this run is ours to continue. A QUEUED run waiting longer than 30 minutes has
    // timed out: its late start must do nothing.
    const queuedCutoff = new Date(clock().getTime() - MATCH_QUEUED_TIMEOUT_MS);
    run = await MatchRun.findOneAndUpdate(
      {
        _id: runId,
        active: true,
        $or: [
          { status: 'PROCESSING' },
          { status: 'QUEUED', createdAt: { $gte: queuedCutoff } },
        ],
      },
      { $set: { status: 'PROCESSING' } },
      { returnDocument: 'after' },
    )
      .select('+preferences +jobs')
      .lean<MatchRunDocument>();
  } catch (error) {
    await handleUnexpected(error, runId, options, log);
    return;
  }
  if (!run) {
    return;
  }

  const claimedRun = run;
  const ownerId = claimedRun.userId.toString();
  const initialJobs = Array.isArray(claimedRun.jobs) ? claimedRun.jobs : [];
  let jobs = initialJobs;
  let totalJobs = claimedRun.totalJobs;
  let scoredCount = 0;
  // Also true on a retry after a crash, when an earlier try finished the quick read.
  let quickReadCompleted = claimedRun.quickReadDone === true;
  let fatalCode: MatchErrorCode | null = null;

  async function runIsActive(): Promise<boolean> {
    return (
      (await MatchRun.exists({
        _id: claimedRun._id,
        status: 'PROCESSING',
        active: true,
      })) !== null
    );
  }

  async function touchRun(): Promise<boolean> {
    // Progress while the quick read is in flight counts for the 10-minute timeout.
    const result = await MatchRun.collection.updateOne(
      { _id: claimedRun._id, status: 'PROCESSING', active: true },
      { $set: { updatedAt: clock() } },
    );
    return result.matchedCount > 0;
  }

  async function finalize(
    status: 'COMPLETED' | 'FAILED',
    errorCode: MatchErrorCode | null,
  ): Promise<boolean> {
    const finished = await MatchRun.findOneAndUpdate(
      { _id: claimedRun._id, status: 'PROCESSING', active: true },
      {
        $set: { status, errorCode, preferences: null, jobs: [] },
        $unset: { active: 1 },
      },
      { returnDocument: 'after' },
    ).lean<MatchRunDocument>();
    return finished !== null;
  }

  async function endRun(fatalCodeToStore: MatchErrorCode | null): Promise<void> {
    const noChosenJobs = quickReadCompleted && totalJobs === 0;
    const complete =
      noChosenJobs ||
      (totalJobs > 0 && scoredCount === totalJobs && fatalCodeToStore === null);
    const status: 'COMPLETED' | 'FAILED' = noChosenJobs
      ? 'COMPLETED'
      : scoredCount > 0
        ? 'COMPLETED'
        : 'FAILED';
    const errorCode: MatchErrorCode | null = complete
      ? null
      : (fatalCodeToStore ?? 'SCORING_FAILED');
    const finished = await finalize(status, errorCode);
    log({
      runId,
      outcome: finished ? `${status}${errorCode ? `:${errorCode}` : ''}` : 'SKIPPED',
    });
    if (finished && status === 'COMPLETED' && complete) {
      // After a complete run, matches for earlier preferences are stale and removed.
      await JobMatch.deleteMany({
        userId: claimedRun.userId,
        preferencesHash: { $ne: claimedRun.preferencesHash },
      });
    }
  }

  try {
    // Count matches already written for this run (a retry after a crash), so those jobs are
    // skipped and the stored progress is reconciled even if the previous try crashed before
    // updating scoredJobs. Rejections are remembered separately, never scored.
    const jobsById = new Map(
      initialJobs.map((job) => [job.jobId.toString(), job]),
    );
    const existing = await JobMatch.find({
      userId: claimedRun.userId,
      jobId: { $in: initialJobs.map((job) => job.jobId) },
      notSuitable: { $ne: true },
    }).lean<JobMatchDocument[]>();
    const scoredJobIds = new Set<string>();
    for (const match of existing) {
      const jobId = match.jobId.toString();
      const job = jobsById.get(jobId);
      if (
        job !== undefined &&
        match.preferencesHash === claimedRun.preferencesHash &&
        match.contentHash === job.contentHash
      ) {
        scoredJobIds.add(jobId);
      }
    }
    scoredCount = scoredJobIds.size;
    await MatchRun.updateOne(
      { _id: claimedRun._id, status: 'PROCESSING', active: true },
      { $set: { scoredJobs: scoredCount } },
    );

    const preferences = claimedRun.preferences;
    if (preferences === null) {
      await endRun(null);
      return;
    }

    const access = await deps.readKey(ownerId);
    if (!access) {
      await endRun('AI_KEY_MISSING');
      return;
    }

    if (!(await runIsActive())) {
      log({ runId, outcome: 'SKIPPED' });
      return;
    }

    // One runner for the run: it remembers refusals and cooldowns for this user's key only.
    const runner = createGeminiRunner({
      transport: deps.createTransport(access.apiKey),
      models: deps.models,
      now: () => clock().getTime(),
      onEvent: (event) => log({ runId, outcome: `gemini:${event.type}` }),
    });

    /** Remembers jobs rated 0, in one write. False when the run ended and nothing was kept. */
    async function storeRejections(rejected: readonly MatchRunJob[]): Promise<boolean> {
      if (rejected.length === 0) {
        return true;
      }
      const scoredAt = clock();
      await JobMatch.bulkWrite(
        rejected.map((job) => ({
          updateOne: {
            filter: { userId: claimedRun.userId, jobId: job.jobId },
            update: {
              $set: {
                preferencesHash: claimedRun.preferencesHash,
                contentHash: job.contentHash,
                score: null,
                requirements: [],
                limitedByExperience: false,
                notSuitable: true,
                scoredAt,
              },
            },
            upsert: true,
          },
        })),
        { ordered: false },
      );
      // Check again after the write. A preferences deletion cancels the run before it deletes the
      // matches, so either that deletion or this one removes the records.
      if (await runIsActive()) {
        return true;
      }
      await JobMatch.deleteMany({
        userId: claimedRun.userId,
        jobId: { $in: rejected.map((job) => job.jobId) },
        preferencesHash: claimedRun.preferencesHash,
        notSuitable: true,
        scoredAt,
      });
      return false;
    }

    if (claimedRun.quickReadDone !== true) {
      const plans = planQuickReadRequests(
        preferences,
        jobs.map((job) => ({ jobId: job.jobId.toString(), content: contentOf(job) })),
      );
      const ratings = new Map<string, QuickReadRating>();

      for (const request of plans) {
        if (!(await runIsActive())) {
          log({ runId, outcome: 'SKIPPED' });
          return;
        }
        const result = await runner.run({
          prompt: request.prompt,
          schema: quickReadAnswerSchema,
          maxOutputTokens: QUICK_READ_MAX_OUTPUT_TOKENS,
          limits: {
            maxCalls: MATCHING_BATCH_MAX_CALLS,
            callTimeoutMs: MATCHING_BATCH_CALL_TIMEOUT_MS,
            totalBudgetMs: MATCHING_BATCH_TOTAL_BUDGET_MS,
          },
        });
        if (!(await touchRun())) {
          log({ runId, outcome: 'SKIPPED' });
          return;
        }
        if (!result.ok) {
          if (result.reason === 'AUTH') {
            await access.markRejected();
            fatalCode = 'AI_KEY_REJECTED';
            break;
          }
          if (result.reason === 'RATE_LIMIT') {
            fatalCode = 'RATE_LIMITED';
            break;
          }
          // A failed request outside these limits leaves its jobs unrated; the next request goes on.
          log({ runId, outcome: 'quick_read_failed' });
          continue;
        }
        const cleaned = cleanQuickReadAnswer(result.value, request.labels);
        request.labels.forEach((label, index) => {
          const rating = cleaned.get(label);
          const jobId = request.jobIds[index];
          if (rating !== undefined && jobId !== undefined) {
            ratings.set(jobId, rating);
          }
        });
      }

      if (fatalCode !== null) {
        await endRun(fatalCode);
        return;
      }

      const choice = chooseQuickReadJobs(
        jobs.map((job) => ({ jobId: job.jobId.toString() })),
        ratings,
      );
      const currentJobsById = new Map(
        jobs.map((job) => [job.jobId.toString(), job]),
      );
      const rejectedJobs = choice.rejectedJobIds.flatMap((jobId) => {
        const job = currentJobsById.get(jobId);
        return job ? [job] : [];
      });
      if (!(await runIsActive()) || !(await storeRejections(rejectedJobs))) {
        log({ runId, outcome: 'SKIPPED' });
        return;
      }

      const rejectedIds = new Set(choice.rejectedJobIds);
      const notRejectedIds = jobs
        .map((job) => job.jobId)
        .filter((jobId) => !rejectedIds.has(jobId.toString()));
      if (notRejectedIds.length > 0) {
        // A retry repeats an unfinished quick read: clear rejections this run stored earlier for
        // jobs it now rates above 0 or leaves unrated.
        await JobMatch.deleteMany({
          userId: claimedRun.userId,
          jobId: { $in: notRejectedIds },
          preferencesHash: claimedRun.preferencesHash,
          notSuitable: true,
        });
      }

      const chosenJobs = choice.chosenJobIds.flatMap((jobId) => {
        const job = currentJobsById.get(jobId);
        return job ? [job] : [];
      });
      const reduced = await MatchRun.findOneAndUpdate(
        { _id: claimedRun._id, status: 'PROCESSING', active: true },
        {
          $set: {
            totalJobs: chosenJobs.length,
            quickReadDone: true,
            jobs: chosenJobs,
          },
        },
        { returnDocument: 'after' },
      )
        .select('+preferences +jobs')
        .lean<MatchRunDocument>();
      if (!reduced) {
        log({ runId, outcome: 'SKIPPED' });
        return;
      }
      jobs = chosenJobs;
      totalJobs = chosenJobs.length;
      quickReadCompleted = true;
    }

    const pending = jobs.filter((job) => !scoredJobIds.has(job.jobId.toString()));

    for (let offset = 0; offset < pending.length; offset += MATCHING_BATCH_SIZE) {
      const batch = pending.slice(offset, offset + MATCHING_BATCH_SIZE);
      if (!(await runIsActive())) {
        log({ runId, outcome: 'SKIPPED' });
        return;
      }

      const labels = batch.map((_job, index) => `J${index + 1}`);
      const prompt = buildMatchingPrompt(
        preferences,
        batch.map((job, index) => ({
          label: labels[index] ?? `J${index + 1}`,
          content: contentOf(job),
        })),
      );
      const result = await runner.run({
        prompt,
        schema: matchingAnswerSchema,
        maxOutputTokens: MATCHING_MAX_OUTPUT_TOKENS,
        limits: {
          maxCalls: MATCHING_BATCH_MAX_CALLS,
          callTimeoutMs: MATCHING_BATCH_CALL_TIMEOUT_MS,
          totalBudgetMs: MATCHING_BATCH_TOTAL_BUDGET_MS,
        },
      });

      if (!result.ok) {
        if (result.reason === 'AUTH') {
          await access.markRejected();
          fatalCode = 'AI_KEY_REJECTED';
          break;
        }
        if (result.reason === 'RATE_LIMIT') {
          fatalCode = 'RATE_LIMITED';
          break;
        }
        // A failed batch does not stop the next one.
        log({ runId, outcome: 'batch_failed' });
        continue;
      }

      const answers = cleanMatchingAnswer(result.value, labels);
      for (let index = 0; index < batch.length; index += 1) {
        const job = batch[index];
        const label = labels[index];
        if (!job || !label) {
          continue;
        }
        const requirements = answers.get(label);
        if (requirements === undefined) {
          // A job missing from the answer stays unscored.
          continue;
        }

        // Write only while the run is active; check again right before the write.
        if (!(await runIsActive())) {
          log({ runId, outcome: 'SKIPPED' });
          return;
        }
        const evaluation = scoreMatchRequirements(requirements, preferences.experienceYears);
        const storedRequirements = requirements.map((requirement) => ({
          text: requirement.text,
          importance: requirement.importance,
          result: requirement.result,
        }));
        const scoredAt = clock();
        const written = await JobMatch.findOneAndUpdate(
          { userId: claimedRun.userId, jobId: job.jobId },
          {
            $set: {
              preferencesHash: claimedRun.preferencesHash,
              contentHash: job.contentHash,
              score: evaluation.score,
              requirements: storedRequirements,
              limitedByExperience: evaluation.limitedByExperience,
              notSuitable: false,
              scoredAt,
            },
          },
          { upsert: true, returnDocument: 'after', runValidators: true },
        ).lean<JobMatchDocument>();
        if (!written) {
          throw new Error('Job match missing after save');
        }

        // Atomic post-check: the conditional increment succeeds only while the run is active.
        // If the run ended at the same moment (preferences deleted, timed out), remove the match
        // that was just written so nothing is left behind.
        const advanced = await MatchRun.updateOne(
          { _id: claimedRun._id, status: 'PROCESSING', active: true },
          { $inc: { scoredJobs: 1 } },
        );
        if (advanced.modifiedCount === 0) {
          await JobMatch.deleteOne({
            _id: written._id,
            preferencesHash: claimedRun.preferencesHash,
            contentHash: job.contentHash,
            scoredAt: written.scoredAt,
          });
          log({ runId, outcome: 'SKIPPED' });
          return;
        }
        scoredJobIds.add(job.jobId.toString());
        scoredCount += 1;
      }
    }

    await endRun(fatalCode);
  } catch (error) {
    await handleUnexpected(error, runId, options, log);
  }
}

async function handleUnexpected(
  error: unknown,
  runId: string,
  options: MatchingProcessOptions,
  log: (event: MatchingLogEvent) => void,
): Promise<void> {
  if (options.attempt < options.maxAttempts) {
    throw error;
  }
  try {
    const current = await MatchRun.findOne(
      { _id: runId, status: 'PROCESSING', active: true },
      'scoredJobs totalJobs',
    ).lean<{ scoredJobs: number; totalJobs: number }>();
    if (current) {
      const allScored = current.totalJobs > 0 && current.scoredJobs >= current.totalJobs;
      const status: 'COMPLETED' | 'FAILED' = current.scoredJobs > 0 ? 'COMPLETED' : 'FAILED';
      const errorCode: MatchErrorCode | null = allScored ? null : 'SCORING_FAILED';
      const finished = await MatchRun.findOneAndUpdate(
        { _id: runId, status: 'PROCESSING', active: true },
        {
          $set: { status, errorCode, preferences: null, jobs: [] },
          $unset: { active: 1 },
        },
        { returnDocument: 'after' },
      ).lean<MatchRunDocument>();
      if (finished && status === 'COMPLETED' && allScored) {
        await JobMatch.deleteMany({
          userId: finished.userId,
          preferencesHash: { $ne: finished.preferencesHash },
        });
      }
    }
  } catch {
    // The database is still down: nothing was recorded, and the raw error is never exposed.
    throw error;
  }
  log({ runId, outcome: 'FAILED:SCORING_FAILED' });
}
