import { Link } from 'react-router-dom'
import { LANE_LANDED_RINGS } from '@/components/shared/lane-styles'
import { StatusBadge } from '@/components/shared/status-badge'
import { Checkbox } from '@/components/ui/checkbox'
import { applicationName, unavailableNotice } from '@/features/applications/application-labels'
import type { TrackedApplication } from '@/features/applications/application-schemas'
import {
  COLUMN_LABELS,
  DEFAULT_SORT_LABEL,
  SORT_BY_LABEL,
  TABLE_LABEL,
  selectRowLabel,
  sortOptionLabel,
} from '@/features/applications/applications-copy'
import { StatusMenu } from '@/features/applications/status-menu'
import type { TrackerListProps } from '@/features/applications/tracker-table'
import { SORT_KEYS, sortFromSelectValue, sortToSelectValue } from '@/features/applications/tracker-rows'
import { UnavailableJobNotice } from '@/features/applications/unavailable-job-notice'
import { formatDate } from '@/lib/format-date'
import { cn } from '@/lib/utils'

interface TrackerCardProps {
  application: TrackedApplication
  selected: boolean
  onToggle: () => void
  moving: boolean
  landed: boolean
  onMove: TrackerListProps['onMove']
  onRemove: TrackerListProps['onRemove']
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{value}</dd>
    </>
  )
}

function DateFact({ label, iso }: { label: string; iso: string | null | undefined }) {
  const text = iso ? formatDate(iso) : ''
  if (!text) return null
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd>
        <time dateTime={iso ?? undefined}>{text}</time>
      </dd>
    </>
  )
}

function TrackerCard({ application, selected, onToggle, moving, landed, onMove, onRemove }: TrackerCardProps) {
  const { job } = application
  const notice = unavailableNotice(application)
  const name = applicationName(application)

  return (
    <li
      data-application={application.id}
      data-landed={landed || undefined}
      aria-busy={moving}
      className={cn(
        'rounded-lg border bg-card p-4 text-card-foreground transition-colors',
        selected && 'bg-muted/60',
        moving && 'opacity-70',
        landed && LANE_LANDED_RINGS[application.status],
      )}
    >
      <div className="flex items-start gap-3">
        <Checkbox
          aria-label={selectRowLabel(name)}
          checked={selected}
          onCheckedChange={onToggle}
          disabled={moving}
          className="mt-0.5"
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <Link
              to={`?application=${application.id}`}
              className="min-w-0 rounded-sm font-medium hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              {notice ? <UnavailableJobNotice notice={notice} variant="card" /> : <span className="break-words">{name}</span>}
            </Link>
            <StatusMenu
              variant="icon"
              status={application.status}
              name={name}
              disabled={moving}
              onMove={(status) => onMove(application, status)}
              onRemove={(menuButton) => onRemove(application, menuButton)}
            />
          </div>
          <div className="mt-2">
            <StatusBadge status={application.status} />
          </div>
          <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
            {job?.company && <Fact label={COLUMN_LABELS.company} value={job.company} />}
            {job?.location && <Fact label={COLUMN_LABELS.location} value={job.location} />}
            {job?.salary && <Fact label={COLUMN_LABELS.salary} value={job.salary} />}
          </dl>
          <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 border-t pt-3 text-xs">
            <DateFact label={COLUMN_LABELS.savedAt} iso={application.savedAt} />
            <DateFact label={COLUMN_LABELS.closingDate} iso={job?.closingDate} />
            <DateFact label={COLUMN_LABELS.appliedAt} iso={application.appliedAt} />
          </dl>
        </div>
      </div>
    </li>
  )
}

/**
 * The phone view of the tracker: one card per job instead of the wide table. Sorting, selection, moving and
 * removing are the same state and actions as the table; only the shapes on screen differ.
 */
export function TrackerCards({ rows, sort, onSortChange, selection, movingIds, landedId, onMove, onRemove }: TrackerListProps) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <label htmlFor="tracker-sort" className="text-sm font-medium">
          {SORT_BY_LABEL}
        </label>
        <select
          id="tracker-sort"
          value={sortToSelectValue(sort)}
          onChange={(event) => onSortChange(sortFromSelectValue(event.target.value))}
          className="h-9 min-w-0 flex-1 rounded-lg border border-input bg-background px-2.5 text-base text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm"
        >
          <option value="">{DEFAULT_SORT_LABEL}</option>
          {SORT_KEYS.flatMap((key) =>
            (['asc', 'desc'] as const).map((direction) => {
              const value = `${key}:${direction}`
              return (
                <option key={value} value={value}>
                  {sortOptionLabel(key, direction)}
                </option>
              )
            }),
          )}
        </select>
      </div>
      <ul aria-label={TABLE_LABEL} className="flex flex-col gap-3">
        {rows.map((application) => (
          <TrackerCard
            key={application.id}
            application={application}
            selected={selection.isSelected(application.id)}
            onToggle={() => selection.toggle(application.id)}
            moving={movingIds.has(application.id)}
            landed={landedId === application.id}
            onMove={onMove}
            onRemove={onRemove}
          />
        ))}
      </ul>
    </div>
  )
}
