import { jobListSchema, jobSchema, type JobApplication } from '@/features/jobs/job-schemas'
import { matchesStateSchema } from '@/features/matches/matches-api'

/** The `application` of a job whose save request has not been answered yet; its real id is not known. */
export const PENDING_APPLICATION_ID = 'pending'

/**
 * Returns `data` with the caller's `application` replaced on the job `jobId`, wherever the cached value holds it:
 * a page of jobs (Explore, My Contributions), one job (detail) or the cached matches list (For you). Anything else
 * is returned unchanged. The job lists, details and matches of every cached query go through this, so the "Saved"
 * state is the same everywhere.
 */
export function withApplication(data: unknown, jobId: string, application: JobApplication | null): unknown {
  const list = jobListSchema.safeParse(data)
  if (list.success) {
    if (!list.data.jobs.some((job) => job.id === jobId)) return data
    return { ...list.data, jobs: list.data.jobs.map((job) => (job.id === jobId ? { ...job, application } : job)) }
  }
  const matches = matchesStateSchema.safeParse(data)
  if (matches.success) {
    if (!matches.data.matches.some((match) => match.job.id === jobId)) return data
    return {
      ...matches.data,
      matches: matches.data.matches.map((match) =>
        match.job.id === jobId ? { ...match, job: { ...match.job, application } } : match,
      ),
    }
  }
  const job = jobSchema.safeParse(data)
  if (job.success && job.data.id === jobId) return { ...job.data, application }
  return data
}

