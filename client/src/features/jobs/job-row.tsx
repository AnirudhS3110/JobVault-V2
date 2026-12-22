import type { ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { CreatorBadge } from '@/components/shared/creator-badge'
import { Badge } from '@/components/ui/badge'
import { NEW_TAG } from '@/features/communities/communities-copy'
import type { Job } from '@/features/jobs/job-schemas'
import { JobMeta } from '@/features/jobs/job-meta'
import { SaveButton } from '@/features/jobs/save-button'
import { SkillList } from '@/features/jobs/skill-list'
import { formatDate, formatRelativeDate } from '@/lib/format-date'

const SKILLS_IN_ROW = 4

/**
 * One job as a separate rounded card: the title is the stretched link so the whole card opens the job, the company
 * tile is decorative, and Save and the page's own actions sit at the lower right above the link. Every string is plain text.
 */
export function JobRow({ job, actions, isNew = false }: { job: Job; actions?: ReactNode; isNew?: boolean }) {
  const fullDate = formatDate(job.createdAt)
  const posted = formatRelativeDate(job.createdAt)
  const location = useLocation()
  const initial = job.company.trim().charAt(0).toUpperCase()

  return (
    <li className="relative flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-card p-4 shadow-sm transition-colors hover:border-primary/30 sm:p-5">
      <div className="flex min-w-0 items-start gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <h2 className="flex min-w-0 flex-wrap items-center gap-2 text-base font-semibold break-words text-balance">
            <Link
              to={`/jobs/${job.id}`}
              state={{ from: `${location.pathname}${location.search}` }}
              className="min-w-0 rounded-sm after:absolute after:inset-0 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring"
            >
              {job.title}
            </Link>
            {isNew && <Badge>{NEW_TAG}</Badge>}
          </h2>
          <p className="min-w-0 text-sm break-words text-foreground/80">{job.company}</p>
          <JobMeta job={job} />
        </div>
        {initial && (
          <span
            aria-hidden="true"
            className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-border bg-muted font-heading text-base font-semibold text-muted-foreground"
          >
            {initial}
          </span>
        )}
      </div>
      <SkillList skills={job.skills} max={SKILLS_IN_ROW} variant="dots" />
      <div className="flex min-w-0 flex-wrap items-end justify-between gap-3 pt-1">
        <div className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground">
          {posted && (
            <time dateTime={job.createdAt} title={fullDate || undefined}>
              {posted}
            </time>
          )}
          <CreatorBadge creator={job.createdBy} />
        </div>
        <div className="relative z-10 flex shrink-0 flex-wrap items-center justify-end gap-2">
          {actions}
          <SaveButton job={job} />
        </div>
      </div>
    </li>
  )
}
