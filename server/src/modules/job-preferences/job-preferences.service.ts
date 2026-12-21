import {
  indexPreferences,
  removePreferences,
  reportSearchIndexFailure,
} from '../embeddings/search-index.js';
import { JobMatch } from '../matching/job-match.model.js';
import { MatchRun } from '../matching/match-run.model.js';
import { JobPreferences, type IJobPreferences, type JobType } from './job-preferences.model.js';
import type { SaveJobPreferencesInput } from './job-preferences.validation.js';

/** What the API returns for job preferences. Never includes the id, user id or creation time. */
export interface JobPreferencesView {
  roles: string[];
  skills: string[];
  experienceYears: number | null;
  summary: string | null;
  locations: string[];
  jobTypes: JobType[];
  updatedAt: Date;
}

function toView(preferences: IJobPreferences): JobPreferencesView {
  return {
    roles: preferences.roles,
    skills: preferences.skills,
    experienceYears: preferences.experienceYears,
    summary: preferences.summary,
    locations: preferences.locations,
    jobTypes: preferences.jobTypes,
    updatedAt: preferences.updatedAt,
  };
}

export async function getJobPreferences(userId: string): Promise<JobPreferencesView | null> {
  const preferences = await JobPreferences.findOne({ userId }).lean<IJobPreferences>();
  return preferences ? toView(preferences) : null;
}

/** Replaces the caller's whole record in one atomic upsert. */
export async function saveJobPreferences(
  userId: string,
  input: SaveJobPreferencesInput,
): Promise<JobPreferencesView> {
  const saved = await JobPreferences.findOneAndUpdate(
    { userId },
    {
      $set: {
        roles: input.roles,
        skills: input.skills,
        experienceYears: input.experienceYears,
        summary: input.summary,
        locations: input.locations,
        jobTypes: input.jobTypes,
      },
    },
    { upsert: true, returnDocument: 'after', runValidators: true },
  ).lean<IJobPreferences>();

  if (!saved) {
    throw new Error('Job preferences missing after save');
  }
  void indexPreferences(userId, saved).catch(reportSearchIndexFailure);
  return toView(saved);
}

/**
 * Deletes the caller's own record, stops an active match run as CANCELLED (removing its copies)
 * and deletes the caller's matches. Works when there is none. Cancelling the run happens before
 * deleting matches, so a worker write racing this request either happens before the run is ended
 * (and is then deleted below) or sees the run inactive and removes its own write.
 */
export async function deleteJobPreferences(userId: string): Promise<void> {
  await JobPreferences.deleteOne({ userId });
  void removePreferences(userId).catch(reportSearchIndexFailure);
  await MatchRun.updateMany(
    {
      userId,
      $or: [{ active: true }, { status: { $in: ['QUEUED', 'PROCESSING'] } }],
    },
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
  await JobMatch.deleteMany({ userId });
}
