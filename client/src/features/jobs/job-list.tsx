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
}

/** The rows of one page. While the next page loads the old one stays, dimmed and marked busy. */
export function JobList({ jobs, isRefreshing, renderActions }: JobListProps) {
  return (
    <ul
      aria-label={RESULTS_LABEL}
      aria-busy={isRefreshing}
      className={cn(
        'divide-y divide-border overflow-hidden rounded-lg border border-border bg-card transition-opacity',
        isRefreshing && 'opacity-60',
      )}
    >
      {jobs.map((job) => (
        <JobRow key={job.id} job={job} actions={renderActions?.(job)} />
      ))}
    </ul>
  )
}
