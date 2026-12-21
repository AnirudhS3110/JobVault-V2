import { Link, useLocation } from 'react-router-dom'
import { VisibilityBadge } from '@/components/shared/visibility-badge'
import { JobOwnerActions } from '@/features/contributions/job-owner-actions'
import { JobMeta } from '@/features/jobs/job-meta'
import type { Job } from '@/features/jobs/job-schemas'
import { sharedInLabel } from '@/features/jobs/jobs-copy'
import { SkillList } from '@/features/jobs/skill-list'
import { formatDate } from '@/lib/format-date'

const SKILLS_IN_ROW = 4

/**
 * One of the person's own jobs, a ruled row like Explore's. The title is the link (stretched over the row so the whole
 * row opens the job); the actions sit above it. Every string is plain text.
 */
export function ContributionRow({ job }: { job: Job }) {
  const posted = formatDate(job.createdAt)
  const location = useLocation()

  return (
    <li className="relative flex flex-col gap-3 px-4 py-4 transition-colors hover:bg-muted/40 sm:px-5 lg:flex-row lg:items-start lg:justify-between lg:gap-6">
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
          <VisibilityBadge visibility={job.visibility} />
          {job.communities.length > 0 && <span className="min-w-0 wrap-anywhere">{sharedInLabel(job.communities)}</span>}
          {posted && <time dateTime={job.createdAt}>Posted {posted}</time>}
        </p>
      </div>
      <div className="relative z-10 shrink-0">
        <JobOwnerActions job={job} />
      </div>
    </li>
  )
}
