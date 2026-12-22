import type { ReactNode } from 'react'
import type { Job } from '@/features/jobs/job-schemas'
import { JobRow } from '@/features/jobs/job-row'
import { RESULTS_LABEL } from '@/features/jobs/jobs-copy'
import { cn } from '@/lib/utils'

interface JobListProps {
  jobs: readonly Job[]
  isRefreshing: boolean
  /** Something else the person can do with a job, next to its save button. */
  renderActions?: (job: Job) => ReactNode
  /** Whether a row deserves a "New" tag; only the community jobs list passes it. */
  isNewJob?: (job: Job) => boolean
}

/** The cards of one page. While the next page loads the old one stays, dimmed and marked busy. */
export function JobList({ jobs, isRefreshing, renderActions, isNewJob }: JobListProps) {
  return (
    <ul
      aria-label={RESULTS_LABEL}
      aria-busy={isRefreshing}
      className={cn('flex flex-col gap-3 transition-opacity', isRefreshing && 'opacity-60')}
    >
      {jobs.map((job) => (
        <JobRow key={job.id} job={job} actions={renderActions?.(job)} isNew={isNewJob?.(job) ?? false} />
      ))}
    </ul>
  )
}
