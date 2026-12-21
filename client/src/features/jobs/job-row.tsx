import type { ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { CreatorBadge } from '@/components/shared/creator-badge'
import type { Job } from '@/features/jobs/job-schemas'
import { JobMeta } from '@/features/jobs/job-meta'
import { SaveButton } from '@/features/jobs/save-button'
import { SkillList } from '@/features/jobs/skill-list'
import { formatDate } from '@/lib/format-date'

const SKILLS_IN_ROW = 4

/**
 * One job in the Explore list, a ruled row like a catalogue entry. The title is the link (stretched over the row
 * so the whole row opens the job); the save button sits above it. Every string is plain text.
 */
export function JobRow({ job, actions }: { job: Job; actions?: ReactNode }) {
  const posted = formatDate(job.createdAt)
  const location = useLocation()

  return (
    <li className="relative flex flex-col gap-3 px-4 py-4 transition-colors hover:bg-muted/40 sm:flex-row sm:items-start sm:justify-between sm:gap-6 sm:px-5">
      <div className="flex min-w-0 flex-col gap-2">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-balance">
            <Link
              to={`/jobs/${job.id}`}
              state={{ from: `${location.pathname}${location.search}` }}
              className="rounded-sm after:absolute after:inset-0 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring"
            >
              {job.title}
            </Link>
          </h2>
          <p className="text-sm text-foreground/80">{job.company}</p>
        </div>
        <JobMeta job={job} />
        <SkillList skills={job.skills} max={SKILLS_IN_ROW} />
        <p className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <CreatorBadge creator={job.createdBy} />
          {posted && <time dateTime={job.createdAt}>Posted {posted}</time>}
        </p>
      </div>
      <div className="relative z-10 flex shrink-0 flex-wrap items-center gap-2">
        {actions}
        <SaveButton job={job} />
      </div>
    </li>
  )
}
