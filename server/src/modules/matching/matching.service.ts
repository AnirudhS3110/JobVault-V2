import { Types } from 'mongoose';
import { AppError } from '../../utils/app-error.js';
import { createSecretBox, type SecretBox } from '../../utils/secret-box.js';
import { AiKey, type IAiKey } from '../ai-keys/ai-key.model.js';
import { Application } from '../applications/application.model.js';
import { JobPreferences } from '../job-preferences/job-preferences.model.js';
import { findMatchingCandidates, findMatchingJobViews, type MatchingJobWithContent } from '../jobs/jobs.service.js';
import type { JobView } from '../jobs/jobs.service.js';
import { JobMatch, type JobMatchDocument, type JobRequirement } from './job-match.model.js';
import { MatchRun, type MatchErrorCode, type MatchRunDocument, type MatchRunStatus } from './match-run.model.js';
import {
  jobContentHash,
  preferencesContentHash,
  toJobContent,
  toPreferencesContent,
  type PreferencesContent,
} from './matching.content.js';
import { MATCH_ERROR_MESSAGES, MATCH_REQUEST_MESSAGES } from './matching.messages.js';
import {
  buildTermRegExp,
  MATCHING_SHORTLIST_SIZE,
  mentionTerms,
  shortlistJobs,
  type ShortlistCandidate,
} from './matching.shortlist.js';

/** The API's only way to reach the matching worker. The payload is the run id and nothing else. */
export interface MatchingQueue {
  enqueue(runId: string): Promise<void>;
}

export const MATCHING_MAX_RUNS_PER_24_HOURS = 5;
export const MATCHING_RUN_WINDOW_MS = 24 * 60 * 60 * 1000;
/** A run not finished after this is reported as FAILED with TIMEOUT and no longer blocks a new one. */
export const MATCHING_STALE_AFTER_MS = 10 * 60 * 1000;
export const MATCHING_CANDIDATE_LIMIT = 500;
export const MATCHING_MAX_MATCHES = 200;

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

function toRunView(run: MatchRunDocument): MatchRunView {
  const incomplete = run.status === 'COMPLETED' && run.scoredJobs < run.totalJobs;
  const needsError = run.status === 'FAILED' || incomplete;
  const code: MatchErrorCode | null = needsError ? (run.errorCode ?? 'SCORING_FAILED') : null;
  return {
    id: run._id.toString(),
    status: run.status,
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

  /** A run that never finished (worker down, crashed) must not block its owner forever. */
  async function failStaleRuns(userId: string, at: Date): Promise<void> {
    const cutoff = new Date(at.getTime() - MATCHING_STALE_AFTER_MS);
    await MatchRun.updateMany(
      {
        userId,
        status: { $in: UNFINISHED },
        createdAt: { $lt: cutoff },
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

    const matches = await JobMatch.find({ userId }).lean<JobMatchDocument[]>();
    const jobIds = matches.map((match) => match.jobId.toString());
    const visible: MatchingJobWithContent[] =
      jobIds.length > 0
        ? await findMatchingJobViews(userId, jobIds, { now: at, includeContent: true })
        : [];
    const visibleById = new Map(visible.map((entry) => [entry.job.id, entry]));

    const ranked = [];
    for (const match of matches) {
      const entry = visibleById.get(match.jobId.toString());
      if (!entry) {
        continue;
      }
      const outdated =
        currentPreferencesHash === null ||
        match.preferencesHash !== currentPreferencesHash ||
        match.contentHash !== jobContentHash(entry.content);
      ranked.push({
        job: entry.job,
        score: match.score,
        requirements: match.requirements,
        outdated,
        scoredAt: match.scoredAt,
        jobCreatedAt: entry.job.createdAt,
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

    const mentionPatterns = mentionTerms(preferencesContent).map((term) => buildTermRegExp(term));
    const candidates = await findMatchingCandidates(userId, {
      excludeJobIds: tracked.map((application) => application.jobId.toString()),
      mentionPatterns,
      now: at,
      limit: MATCHING_CANDIDATE_LIMIT,
    });
    const shortlistCandidates: ShortlistCandidate[] = candidates.map((job) => ({
      jobId: job._id.toString(),
      createdAt: job.createdAt,
      content: toJobContent(job),
    }));
    const chosen = shortlistJobs(
      preferencesContent,
      shortlistCandidates,
      existingMatches.map((match) => ({
        jobId: match.jobId.toString(),
        preferencesHash: match.preferencesHash,
        contentHash: match.contentHash,
      })),
      MATCHING_SHORTLIST_SIZE,
    );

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
        totalJobs: chosen.length,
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
