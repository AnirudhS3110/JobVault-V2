import { Types } from 'mongoose';
import { AppError } from '../../utils/app-error.js';
import { createSecretBox, type SecretBox } from '../../utils/secret-box.js';
import { AiKey, type IAiKey } from '../ai-keys/ai-key.model.js';
import { Application } from '../applications/application.model.js';
import {
  indexJobs,
  indexPreferences,
  isSearchIndexConfigured,
  loadJobVectors,
  reportSearchIndexFailure,
  waitForPreferencesVector,
} from '../embeddings/search-index.js';
import { similarity } from '../embeddings/embeddings.service.js';
import { JobPreferences } from '../job-preferences/job-preferences.model.js';
import {
  findMatchingJobViews,
  findMatchingJobsByIds,
  iterateMatchingCandidates,
  loadMatchingJobContents,
  loadVisibleJobContents,
} from '../jobs/jobs.service.js';
import type { JobView } from '../jobs/jobs.service.js';
import { JobMatch, type JobMatchDocument, type JobRequirement } from './job-match.model.js';
import {
  MATCH_QUEUED_TIMEOUT_MS,
  MatchRun,
  type MatchErrorCode,
  type MatchRunDocument,
  type MatchRunStatus,
} from './match-run.model.js';
import {
  jobContentHash,
  preferencesContentHash,
  toJobContent,
  toPreferencesContent,
  type JobContent,
  type PreferencesContent,
} from './matching.content.js';
import { MATCH_ERROR_MESSAGES, MATCH_REQUEST_MESSAGES } from './matching.messages.js';
import { QUICK_READ_JOBS_PER_RUN } from './matching.quick-read.js';
import { createRelevanceScorer } from './matching.shortlist.js';
import { rankCandidates, type RankingCandidate } from './matching.ranking.js';

/** The API's only way to reach the matching worker. The payload is the run id and nothing else. */
export interface MatchingQueue {
  enqueue(runId: string): Promise<void>;
}

export const MATCHING_MAX_RUNS_PER_24_HOURS = 5;
export const MATCHING_RUN_WINDOW_MS = 24 * 60 * 60 * 1000;
/** A processing run with no progress for this long is reported as FAILED with TIMEOUT. */
export const MATCHING_STALE_AFTER_MS = 10 * 60 * 1000;
/** A run still waiting in the queue for this long is reported as FAILED with TIMEOUT. */
export const MATCHING_QUEUED_STALE_AFTER_MS = MATCH_QUEUED_TIMEOUT_MS;
export const MATCHING_MAX_MATCHES = 200;
/** How long a run start waits for a missing preferences vector before ranking by keywords alone. */
export const MATCHING_PREFS_VECTOR_WAIT_MS = 5 * 1000;
export const MATCHING_VECTOR_CHUNK_SIZE = 500;
export const MATCHING_CANDIDATE_YIELD_EVERY = 200;
/** Jobs updated shortly before a match was scored get their text checked for the outdated flag. */
export const MATCHING_OUTDATED_LOOKBACK_MS = 60 * 1000;

const UNFINISHED: readonly MatchRunStatus[] = ['QUEUED', 'PROCESSING'];

export interface MatchingServiceOptions {
  /** `null` when no encryption secret: no run can be started. Existing matches still load. */
  encryptionSecret: string | null;
  /** `null` when Redis is not configured: no run can be started. Existing matches still load. */
  queue: MatchingQueue | null;
  now: () => Date;
}

export interface MatchRunView {
  id: string;
  status: MatchRunStatus;
  consideredJobs: number;
  totalJobs: number;
  scoredJobs: number;
  incomplete: boolean;
  error: { code: MatchErrorCode; message: string } | null;
  createdAt: Date;
}

export interface MatchItemView {
  job: JobView;
  score: number | null;
  requirements: JobRequirement[];
  limitedByExperience: boolean;
  outdated: boolean;
  scoredAt: Date;
}

export interface MatchesState {
  available: boolean;
  matches: MatchItemView[];
  run: MatchRunView | null;
}

export interface StartRunData extends MatchesState {
  nothingNew?: true;
}

export interface StartRunResult {
  statusCode: 200 | 202;
  data: StartRunData;
}

function isDuplicateKeyError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  return (error as { code?: unknown }).code === 11000;
}

function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

function toRunView(run: MatchRunDocument): MatchRunView {
  const incomplete = run.status === 'COMPLETED' && run.scoredJobs < run.totalJobs;
  const needsError = run.status === 'FAILED' || incomplete;
  const code: MatchErrorCode | null = needsError ? (run.errorCode ?? 'SCORING_FAILED') : null;
  return {
    id: run._id.toString(),
    status: run.status,
    consideredJobs: run.consideredJobs ?? 0,
    totalJobs: run.totalJobs,
    scoredJobs: run.scoredJobs,
    incomplete,
    error: code ? { code, message: MATCH_ERROR_MESSAGES[code] } : null,
    createdAt: run.createdAt,
  };
}

function toMatchView(entry: {
  job: JobView;
  score: number | null;
  requirements: readonly JobRequirement[];
  limitedByExperience: boolean;
  outdated: boolean;
  scoredAt: Date;
  jobCreatedAt: Date;
}): MatchItemView {
  return {
    job: entry.job,
    score: entry.score,
    requirements: entry.requirements.map((requirement) => ({
      text: requirement.text,
      importance: requirement.importance,
      result: requirement.result,
    })),
    limitedByExperience: entry.limitedByExperience,
    outdated: entry.outdated,
    scoredAt: entry.scoredAt,
  };
}

export function createMatchingService(options: MatchingServiceOptions) {
  const { queue, now } = options;
  const box: SecretBox | null =
    options.encryptionSecret === null ? null : createSecretBox(options.encryptionSecret);
  const available = box !== null && queue !== null;

  function requireAvailable(): { box: SecretBox; queue: MatchingQueue } {
    if (!box || !queue) {
      throw new AppError(503, 'MATCHING_UNAVAILABLE', MATCH_REQUEST_MESSAGES.MATCHING_UNAVAILABLE);
    }
    return { box, queue };
  }

  /**
   * Once a worker owns a run (PROCESSING), every progress write updates updatedAt, so ten quiet
   * minutes means it is stuck. A QUEUED run may simply be waiting behind other runs, so it gets 30
   * minutes; after that no worker is running, and the worker ignores it if it still turns up.
   */
  async function failStaleRuns(userId: string, at: Date): Promise<void> {
    const processingCutoff = new Date(at.getTime() - MATCHING_STALE_AFTER_MS);
    const queuedCutoff = new Date(at.getTime() - MATCHING_QUEUED_STALE_AFTER_MS);
    await MatchRun.updateMany(
      {
        userId,
        active: true,
        $or: [
          {
            status: 'PROCESSING',
            updatedAt: { $lt: processingCutoff },
          },
          {
            status: 'QUEUED',
            createdAt: { $lt: queuedCutoff },
          },
        ],
      },
      {
        $set: {
          status: 'FAILED',
          errorCode: 'TIMEOUT',
          preferences: null,
          jobs: [],
        },
        $unset: { active: 1 },
      },
    );
  }

  /** A working key exists, is ACTIVE and can be decrypted on this server. */
  async function hasWorkingKey(secretBox: SecretBox, userId: string): Promise<boolean> {
    const key = await AiKey.findOne({ userId, status: 'ACTIVE' }).lean<IAiKey>();
    if (!key) {
      return false;
    }
    try {
      secretBox.open(key, userId);
      return true;
    } catch {
      return false;
    }
  }

  async function buildState(userId: string, at: Date): Promise<MatchesState> {
    const preferences = await JobPreferences.findOne({ userId }).lean();
    const currentPreferencesHash = preferences
      ? preferencesContentHash(toPreferencesContent(preferences))
      : null;

    const matches = await JobMatch.find({ userId, notSuitable: { $ne: true } }).lean<
      JobMatchDocument[]
    >();
    const jobIds = matches.map((match) => match.jobId.toString());
    const visible: JobView[] =
      jobIds.length > 0
        ? await findMatchingJobViews(userId, jobIds, { now: at, includeContent: false })
        : [];
    const visibleById = new Map(visible.map((entry) => [entry.id, entry]));

    // Only jobs changed shortly before (or after) they were scored need their text checked.
    const suspiciousIds = new Set<string>();
    for (const match of matches) {
      const id = match.jobId.toString();
      const entry = visibleById.get(id);
      if (!entry) {
        continue;
      }
      if (entry.updatedAt.getTime() >= match.scoredAt.getTime() - MATCHING_OUTDATED_LOOKBACK_MS) {
        suspiciousIds.add(id);
      }
    }
    const suspiciousContents =
      suspiciousIds.size > 0
        ? await loadVisibleJobContents(userId, [...suspiciousIds], { now: at })
        : new Map<string, JobContent>();

    const ranked = [];
    for (const match of matches) {
      const id = match.jobId.toString();
      const entry = visibleById.get(id);
      if (!entry) {
        continue;
      }
      const content = suspiciousContents.get(id);
      const contentChanged =
        content !== undefined && match.contentHash !== jobContentHash(content);
      const outdated =
        currentPreferencesHash === null ||
        match.preferencesHash !== currentPreferencesHash ||
        contentChanged;
      ranked.push({
        job: entry,
        score: match.score,
        requirements: match.requirements,
        limitedByExperience: Boolean(match.limitedByExperience),
        outdated,
        scoredAt: match.scoredAt,
        jobCreatedAt: entry.createdAt,
      });
    }

    ranked.sort((a, b) => {
      if (a.score === null && b.score !== null) {
        return 1;
      }
      if (a.score !== null && b.score === null) {
        return -1;
      }
      if (a.score !== null && b.score !== null && a.score !== b.score) {
        return b.score - a.score;
      }
      return (
        b.jobCreatedAt.getTime() - a.jobCreatedAt.getTime() ||
        b.job.id.localeCompare(a.job.id)
      );
    });

    const run = await MatchRun.findOne({
      userId,
      createdAt: { $gt: new Date(at.getTime() - MATCHING_RUN_WINDOW_MS) },
    })
      .sort({ createdAt: -1, _id: -1 })
      .lean<MatchRunDocument>();

    return {
      available,
      matches: ranked.slice(0, MATCHING_MAX_MATCHES).map(toMatchView),
      run: run ? toRunView(run) : null,
    };
  }

  async function getMatches(userId: string): Promise<MatchesState> {
    const at = now();
    await failStaleRuns(userId, at);
    return buildState(userId, at);
  }

  async function requestMissingJobVectors(jobIds: readonly string[]): Promise<void> {
    if (!isSearchIndexConfigured() || jobIds.length === 0) {
      return;
    }
    for (let offset = 0; offset < jobIds.length; offset += MATCHING_VECTOR_CHUNK_SIZE) {
      const chunk = jobIds.slice(offset, offset + MATCHING_VECTOR_CHUNK_SIZE);
      try {
        const jobs = await findMatchingJobsByIds(chunk);
        await indexJobs(jobs);
      } catch {
        reportSearchIndexFailure();
      }
    }
  }

  async function startRun(userId: string): Promise<StartRunResult> {
    const { box: secretBox, queue: activeQueue } = requireAvailable();
    const at = now();

    // Housekeeping before the active-run check, so a stale run never blocks a new one.
    await failStaleRuns(userId, at);

    const preferences = await JobPreferences.findOne({ userId }).lean();
    if (!preferences) {
      throw new AppError(409, 'PREFERENCES_REQUIRED', MATCH_REQUEST_MESSAGES.PREFERENCES_REQUIRED);
    }

    if (!(await hasWorkingKey(secretBox, userId))) {
      throw new AppError(409, 'AI_KEY_REQUIRED', MATCH_REQUEST_MESSAGES.AI_KEY_REQUIRED);
    }

    const active = await MatchRun.findOne({
      userId,
      $or: [{ active: true }, { status: { $in: UNFINISHED } }],
    }).lean<MatchRunDocument>();
    if (active) {
      return { statusCode: 200, data: await buildState(userId, at) };
    }

    const since = new Date(at.getTime() - MATCHING_RUN_WINDOW_MS);
    const runCount = await MatchRun.countDocuments({ userId, createdAt: { $gt: since } });
    if (runCount >= MATCHING_MAX_RUNS_PER_24_HOURS) {
      throw new AppError(429, 'MATCH_LIMIT_REACHED', MATCH_REQUEST_MESSAGES.MATCH_LIMIT_REACHED);
    }

    const preferencesContent: PreferencesContent = toPreferencesContent(preferences);
    const preferencesHash = preferencesContentHash(preferencesContent);
    const [tracked, existingMatches] = await Promise.all([
      Application.find({ userId }, 'jobId').lean<{ jobId: Types.ObjectId }[]>(),
      JobMatch.find({ userId }, 'jobId preferencesHash contentHash').lean<
        { jobId: Types.ObjectId; preferencesHash: string; contentHash: string }[]
      >(),
    ]);
    const trackedIds = tracked.map((application) => application.jobId.toString());
    const currentMatchHashes = new Map(
      existingMatches
        .filter((match) => match.preferencesHash === preferencesHash)
        .map((match) => [match.jobId.toString(), match.contentHash]),
    );

    const scoreRelevance = createRelevanceScorer(preferencesContent);
    const candidates: RankingCandidate[] = [];
    const currentlyMatched = new Set<string>();
    let seen = 0;

    for await (const job of iterateMatchingCandidates(userId, {
      excludeJobIds: trackedIds,
      now: at,
    })) {
      const content = toJobContent(job);
      const relevance = scoreRelevance({
        title: content.title,
        description: content.description,
        skills: content.skills,
        location: content.location,
        employmentType: content.employmentType,
      });
      const jobId = job._id.toString();
      const existingHash = currentMatchHashes.get(jobId);
      if (existingHash !== undefined && jobContentHash(content) === existingHash) {
        currentlyMatched.add(jobId);
      }
      candidates.push({
        jobId,
        createdAt: job.createdAt,
        keywordScore: relevance?.total ?? null,
        similarity: null,
        experience: job.experience,
      });
      seen += 1;
      if (seen % MATCHING_CANDIDATE_YIELD_EVERY === 0) {
        await yieldToEventLoop();
      }
    }

    if (candidates.length === 0) {
      const state = await buildState(userId, at);
      return { statusCode: 200, data: { ...state, nothingNew: true } };
    }

    if (isSearchIndexConfigured()) {
      try {
        await indexPreferences(userId, preferencesContent);
      } catch {
        reportSearchIndexFailure();
      }
    }
    const preferencesVector = await waitForPreferencesVector(
      userId,
      preferencesContent,
      MATCHING_PREFS_VECTOR_WAIT_MS,
    );

    const jobVectors = new Map<string, Float32Array>();
    for (
      let offset = 0;
      offset < candidates.length;
      offset += MATCHING_VECTOR_CHUNK_SIZE
    ) {
      const chunk = candidates
        .slice(offset, offset + MATCHING_VECTOR_CHUNK_SIZE)
        .map((candidate) => candidate.jobId);
      const loaded = await loadJobVectors(chunk);
      for (const [jobId, vector] of loaded) {
        jobVectors.set(jobId, vector);
      }
    }

    if (isSearchIndexConfigured()) {
      const missingVectors = candidates
        .filter((candidate) => !jobVectors.has(candidate.jobId))
        .map((candidate) => candidate.jobId);
      await requestMissingJobVectors(missingVectors);
    }

    const rankingCandidates: RankingCandidate[] = candidates.map((candidate) => {
      const vector = jobVectors.get(candidate.jobId);
      const jobSimilarity =
        preferencesVector !== null && vector !== undefined
          ? similarity(preferencesVector, vector)
          : null;
      return { ...candidate, similarity: jobSimilarity };
    });

    const ranked = rankCandidates(rankingCandidates, preferencesContent.experienceYears, {
      hasPreferencesVector: preferencesVector !== null,
    });
    const chosenCandidates = ranked
      .filter((entry) => !currentlyMatched.has(entry.jobId))
      .slice(0, QUICK_READ_JOBS_PER_RUN);

    if (chosenCandidates.length === 0) {
      const state = await buildState(userId, at);
      return { statusCode: 200, data: { ...state, nothingNew: true } };
    }

    const contents = await loadMatchingJobContents(
      userId,
      chosenCandidates.map((entry) => entry.jobId),
      { excludeJobIds: trackedIds, now: at },
    );
    const contentById = new Map(contents.map((entry) => [entry.jobId, entry.content]));
    const chosen: { jobId: string; content: JobContent; contentHash: string }[] = [];
    for (const entry of chosenCandidates) {
      const content = contentById.get(entry.jobId);
      if (!content) {
        // Made private, deleted, closed or tracked between ranking and this re-read.
        continue;
      }
      chosen.push({ jobId: entry.jobId, content, contentHash: jobContentHash(content) });
    }

    if (chosen.length === 0) {
      const state = await buildState(userId, at);
      return { statusCode: 200, data: { ...state, nothingNew: true } };
    }

    let created: MatchRunDocument;
    try {
      const document = await MatchRun.create({
        userId,
        status: 'QUEUED',
        active: true,
        preferencesHash,
        preferences: preferencesContent,
        jobs: chosen.map((entry) => ({
          jobId: new Types.ObjectId(entry.jobId),
          contentHash: entry.contentHash,
          ...entry.content,
        })),
        consideredJobs: chosen.length,
        quickReadDone: false,
        totalJobs: 0,
        scoredJobs: 0,
        errorCode: null,
        createdAt: at,
        updatedAt: at,
      });
      created = document.toObject<MatchRunDocument>();
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        const winner = await MatchRun.findOne({
          userId,
          $or: [{ active: true }, { status: { $in: UNFINISHED } }],
        }).lean<MatchRunDocument>();
        if (winner) {
          return { statusCode: 200, data: await buildState(userId, at) };
        }
      }
      throw error;
    }

    // A deletion racing the run creation may have run before this record existed.
    const stillSaved = await JobPreferences.exists({ userId });
    if (!stillSaved) {
      await MatchRun.updateOne(
        { _id: created._id },
        {
          $set: {
            status: 'FAILED',
            errorCode: 'CANCELLED',
            preferences: null,
            jobs: [],
          },
          $unset: { active: 1 },
        },
      );
      throw new AppError(409, 'PREFERENCES_REQUIRED', MATCH_REQUEST_MESSAGES.PREFERENCES_REQUIRED);
    }

    try {
      await activeQueue.enqueue(created._id.toString());
    } catch {
      // Neither the error text nor connection details are stored or returned.
      await MatchRun.updateOne(
        { _id: created._id },
        {
          $set: {
            status: 'FAILED',
            errorCode: 'QUEUE_UNAVAILABLE',
            preferences: null,
            jobs: [],
          },
          $unset: { active: 1 },
        },
      );
      throw new AppError(503, 'MATCHING_UNAVAILABLE', MATCH_REQUEST_MESSAGES.MATCHING_UNAVAILABLE);
    }

    return { statusCode: 202, data: await buildState(userId, at) };
  }

  return { isAvailable: () => available, getMatches, startRun };
}

export type MatchingService = ReturnType<typeof createMatchingService>;
