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
  return toView(saved);
}

/** Deletes the caller's own record. Works when there is none. */
export async function deleteJobPreferences(userId: string): Promise<void> {
  await JobPreferences.deleteOne({ userId });
}
