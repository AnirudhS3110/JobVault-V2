import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { CreatorBadge } from '@/components/shared/creator-badge'
import { VisibilityBadge } from '@/components/shared/visibility-badge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { JobMeta } from '@/features/jobs/job-meta'
import { SaveButton } from '@/features/jobs/save-button'
import { SkillList } from '@/features/jobs/skill-list'
import { sharedInLabel } from '@/features/jobs/jobs-copy'
import { bandForScore, type MatchBand } from '@/features/matches/match-bands'
import type { Match, Requirement, RequirementResult } from '@/features/matches/matches-api'
import {
  BAND_LABELS,
  LIMITED_BY_EXPERIENCE,
  NICE_TO_HAVE,
  NO_SCORE,
  OUTDATED,
  REQUIREMENT_LABELS,
  SHOW_ALL_REQUIREMENTS,
  SHOW_FEWER_REQUIREMENTS,
} from '@/features/matches/matches-copy'
import { formatDate } from '@/lib/format-date'

const SKILLS_IN_ROW = 4
const REQUIREMENTS_IN_RESULT = 3
const REQUIREMENT_RESULT_ORDER: readonly RequirementResult[] = ['MET', 'PARTLY', 'MISSING']

const BAND_VARIANTS: Record<MatchBand, 'default' | 'secondary' | 'outline'> = {
  strong: 'default',
  good: 'secondary',
  weaker: 'outline',
  unscored: 'outline',
}

/** Must-haves first inside each result; otherwise the order the server (the model) gave is kept. */
function mustFirst(items: readonly Requirement[]): Requirement[] {
  return [...items].sort((a, b) => Number(a.importance !== 'MUST') - Number(b.importance !== 'MUST'))
}

interface RequirementsProps {
  requirements: readonly Requirement[]
}

function Requirements({ requirements }: RequirementsProps) {
  const [expanded, setExpanded] = useState(false)
  if (requirements.length === 0) return null

  const sections = REQUIREMENT_RESULT_ORDER.map((result) => ({
    result,
    items: mustFirst(requirements.filter((requirement) => requirement.result === result)),
  })).filter((section) => section.items.length > 0)
  const hasMore = sections.some((section) => section.items.length > REQUIREMENTS_IN_RESULT)

  return (
    <div className="flex flex-col gap-2">
      <div className="grid gap-x-4 gap-y-2 sm:grid-cols-3">
        {sections.map(({ result, items }) => {
          const shown = expanded ? items : items.slice(0, REQUIREMENTS_IN_RESULT)
          return (
            <div key={result} className="min-w-0">
              <p className="text-xs font-medium text-muted-foreground">{REQUIREMENT_LABELS[result]}</p>
              <ul className="mt-1 flex flex-col gap-1 text-sm">
                {shown.map((requirement, index) => (
                  <li
                    key={`${requirement.text}:${index}`}
                    className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0.5"
                  >
                    <span className="min-w-0 break-words">{requirement.text}</span>
                    {requirement.importance === 'NICE' && (
                      <span className="text-xs text-muted-foreground">{NICE_TO_HAVE}</span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )
        })}
      </div>
      {hasMore && (
        <Button
          type="button"
          variant="link"
          size="sm"
          className="relative z-10 h-auto w-fit p-0 max-lg:min-h-6"
          aria-expanded={expanded}
          onClick={() => setExpanded((open) => !open)}
        >
          {expanded ? SHOW_FEWER_REQUIREMENTS : SHOW_ALL_REQUIREMENTS}
        </Button>
      )}
    </div>
  )
}

/**
 * One match in the "For you" list. Like Explore's row, the title is the link stretched over the row; the score and
 * its band words, the job's facts, what is met, partly met and missing, and the save button stay readable on their own.
 */
export function MatchRow({ match }: { match: Match }) {
  const { job, score, requirements, limitedByExperience, outdated } = match
  const posted = formatDate(job.createdAt)
  const location = useLocation()
  const band = bandForScore(score)

  return (
    <li className="relative flex flex-col gap-3 px-4 py-4 transition-colors hover:bg-muted/40 sm:px-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex min-w-0 flex-wrap items-start gap-x-4 gap-y-2">
            <div className="flex shrink-0 flex-col items-start gap-1">
              <span className="text-2xl font-semibold tabular-nums">{score === null ? NO_SCORE : `${score}%`}</span>
              <Badge variant={BAND_VARIANTS[band]}>{BAND_LABELS[band]}</Badge>
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="text-base font-semibold text-balance">
                <Link
                  to={`/jobs/${job.id}`}
                  state={{ from: `${location.pathname}${location.search}` }}
                  className="rounded-sm after:absolute after:inset-0 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring"
                >
                  {job.title}
                </Link>
              </h3>
              <p className="text-sm text-foreground/80">{job.company}</p>
            </div>
          </div>
          <JobMeta job={job} />
          <SkillList skills={job.skills} max={SKILLS_IN_ROW} />
          <p className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <CreatorBadge creator={job.createdBy} />
            {job.visibility === 'COMMUNITY' && <VisibilityBadge visibility={job.visibility} />}
            {job.communities.length > 0 && (
              <span className="min-w-0 wrap-anywhere">{sharedInLabel(job.communities)}</span>
            )}
            {posted && <time dateTime={job.createdAt}>Posted {posted}</time>}
            {outdated && <Badge variant="outline">{OUTDATED}</Badge>}
          </p>
          <Requirements requirements={requirements} />
          {limitedByExperience && <p className="text-xs text-muted-foreground">{LIMITED_BY_EXPERIENCE}</p>}
        </div>
        <div className="relative z-10 flex shrink-0 flex-wrap items-center gap-2">
          <SaveButton job={job} />
        </div>
      </div>
    </li>
  )
}
