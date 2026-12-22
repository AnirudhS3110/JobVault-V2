import { ArrowDown, ArrowUp, ChevronsUpDown } from 'lucide-react'
import { Link } from 'react-router-dom'
import { LANE_LANDED_RINGS } from '@/components/shared/lane-styles'
import { StatusBadge } from '@/components/shared/status-badge'
import { Checkbox } from '@/components/ui/checkbox'
import { applicationName, unavailableNotice } from '@/features/applications/application-labels'
import type { TrackedApplication } from '@/features/applications/application-schemas'
import { COLUMN_LABELS, NO_VALUE, TABLE_LABEL, selectRowLabel } from '@/features/applications/applications-copy'
import { StatusMenu } from '@/features/applications/status-menu'
import { SORT_KEYS, nextSort, type SortKey, type SortState } from '@/features/applications/tracker-rows'
import type { TrackerSelection } from '@/features/applications/use-tracker-selection'
import { UnavailableJobNotice } from '@/features/applications/unavailable-job-notice'
import { formatDate } from '@/lib/format-date'
import { cn } from '@/lib/utils'
import type { ApplicationStatus } from '@/types/application-status'

export interface TrackerListProps {
  rows: readonly TrackedApplication[]
  sort: SortState | null
  onSortChange: (sort: SortState | null) => void
  selection: TrackerSelection
  movingIds: ReadonlySet<string>
  /** The record whose move the server has just saved, if any (its row wears a short ring). */
  landedId: string | null
  onMove: (application: TrackedApplication, status: ApplicationStatus) => void
  onRemove: (application: TrackedApplication, menuButton: HTMLElement | null) => void
}

type TrackerTableProps = TrackerListProps

function SortHeader({ column, sort, onSortChange }: { column: SortKey; sort: SortState | null; onSortChange: (sort: SortState | null) => void }) {
  const active = sort?.key === column
  const Icon = !active ? ChevronsUpDown : sort.direction === 'asc' ? ArrowUp : ArrowDown
  return (
    <th scope="col" aria-sort={active ? (sort.direction === 'asc' ? 'ascending' : 'descending') : undefined} className="border-b bg-muted/40 p-0 text-left font-medium">
      <button
        type="button"
        onClick={() => onSortChange(nextSort(sort, column))}
        className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left whitespace-nowrap hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
      >
        {COLUMN_LABELS[column]}
        <Icon aria-hidden="true" className={cn('size-3.5 shrink-0', active ? 'text-foreground' : 'text-muted-foreground')} />
      </button>
    </th>
  )
}

function Cell({ value }: { value: string | null | undefined }) {
  return <td className="max-w-64 px-3 py-2.5 align-middle">{value ? <span className="break-words">{value}</span> : <span className="text-muted-foreground">{NO_VALUE}</span>}</td>
}

function DateCell({ iso }: { iso: string | null | undefined }) {
  const text = iso ? formatDate(iso) : ''
  return (
    <td className="px-3 py-2.5 align-middle whitespace-nowrap">
      {text ? <time dateTime={iso ?? undefined}>{text}</time> : <span className="text-muted-foreground">{NO_VALUE}</span>}
    </td>
  )
}

function TrackerRow({
  application,
  selected,
  onToggle,
  moving,
  landed,
  onMove,
  onRemove,
}: {
  application: TrackedApplication
  selected: boolean
  onToggle: () => void
  moving: boolean
  landed: boolean
  onMove: TrackerTableProps['onMove']
  onRemove: TrackerTableProps['onRemove']
}) {
  const { job } = application
  const notice = unavailableNotice(application)
  const name = applicationName(application)

  return (
    <tr
      data-application={application.id}
      // `index.css` draws the ring from this attribute and fades it; under reduced motion it stays as it is.
      data-landed={landed || undefined}
      aria-busy={moving}
      className={cn(
        'border-b transition-colors last:border-b-0 hover:bg-muted/40',
        selected && 'bg-muted/60',
        moving && 'opacity-70',
        landed && LANE_LANDED_RINGS[application.status],
      )}
    >
      <td className="w-10 px-3 py-2.5 align-middle">
        <Checkbox aria-label={selectRowLabel(name)} checked={selected} onCheckedChange={onToggle} disabled={moving} />
      </td>
      <th scope="row" className="min-w-48 px-3 py-2.5 text-left align-middle font-medium">
        <Link to={`?application=${application.id}`} className="rounded-sm hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
          {notice ? <UnavailableJobNotice notice={notice} variant="card" /> : <span className="break-words">{name}</span>}
        </Link>
      </th>
      <Cell value={job?.company} />
      <Cell value={job?.salary} />
      <Cell value={job?.location} />
      <td className="px-3 py-2.5 align-middle">
        <StatusBadge status={application.status} />
      </td>
      <DateCell iso={application.savedAt} />
      <DateCell iso={job?.closingDate} />
      <DateCell iso={application.appliedAt} />
      <td className="w-12 px-2 py-2.5 text-right align-middle">
        <StatusMenu
          variant="icon"
          status={application.status}
          name={name}
          disabled={moving}
          onMove={(status) => onMove(application, status)}
          onRemove={(menuButton) => onRemove(application, menuButton)}
        />
      </td>
    </tr>
  )
}

/**
 * One row per tracked job, sortable by any column. The title opens the record in the sheet; the tick selects the row
 * for Manage selected; the menu at the end changes one row's status or removes it. It scrolls sideways on a narrow
 * screen, and the scrolling region takes focus so the keyboard can reach the columns that are off screen.
 */
export function TrackerTable({ rows, sort, onSortChange, selection, movingIds, landedId, onMove, onRemove }: TrackerTableProps) {
  return (
    <div role="region" aria-label={TABLE_LABEL} tabIndex={0} className="relative overflow-x-auto rounded-lg border bg-card focus-visible:outline-2 focus-visible:outline-ring">
      <table className="w-full min-w-[56rem] border-collapse text-sm">
        <caption className="sr-only">{TABLE_LABEL}</caption>
        <thead>
          <tr>
            <th scope="col" className="w-10 border-b bg-muted/40 px-3 py-2.5">
              <span className="sr-only">Select</span>
            </th>
            {SORT_KEYS.map((column) => (
              <SortHeader key={column} column={column} sort={sort} onSortChange={onSortChange} />
            ))}
            <th scope="col" className="w-12 border-b bg-muted/40 px-2 py-2.5">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((application) => (
            <TrackerRow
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
        </tbody>
      </table>
    </div>
  )
}
