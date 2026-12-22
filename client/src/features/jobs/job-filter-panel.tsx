import { ChevronDown } from 'lucide-react'
import { useCallback, useEffect, useId, useState, type CSSProperties, type ReactNode } from 'react'
import { ErrorState } from '@/components/shared/error-state'
import {
  activeFilterCount,
  EXPERIENCE_ANY as EXPERIENCE_ANY_POSITION,
  EXPERIENCE_MIN,
  type ExploreParams,
  type FilterListName,
  type PostedWithin,
} from '@/features/jobs/explore-filters'
import type { FilterOption, JobFilters } from '@/features/jobs/job-schemas'
import {
  ANY_TIME,
  appliedLabel,
  CLEAR_ALL,
  durationOptionLabel,
  EXPERIENCE_ANY,
  EXPERIENCE_ZERO,
  experienceBubble,
  experienceValueText,
  FILTER_OPTIONS_VISIBLE,
  FILTER_SECTION_TITLES,
  FILTERS_HEADING,
  FILTERS_LOADING,
  HIDE_CLOSED_JOBS,
  JOB_DEPARTMENT_LABELS,
  JOB_TYPE_LABELS,
  LOAD_FILTERS_ERROR_TITLE,
  POSTED_WITHIN_LABELS,
  SALARY_BAND_LABELS,
  STIPEND_BAND_LABELS,
  VIEW_LESS,
  VIEW_MORE,
  WORK_MODE_LABELS,
} from '@/features/jobs/jobs-copy'
import { cn } from '@/lib/utils'

type LabelMap = Record<string, string>

function labelFrom(labels: LabelMap, value: string): string {
  return labels[value] ?? value
}

const DEPARTMENTS = JOB_DEPARTMENT_LABELS as unknown as LabelMap
const WORK_MODES = WORK_MODE_LABELS as unknown as LabelMap
const JOB_TYPES = JOB_TYPE_LABELS as unknown as LabelMap
const SALARY_BANDS = SALARY_BAND_LABELS as unknown as LabelMap
const STIPEND_BANDS = STIPEND_BAND_LABELS as unknown as LabelMap
const POSTED_WITHIN = POSTED_WITHIN_LABELS

interface ListSectionConfig {
  name: FilterListName
  title: string
  label: (value: string) => string
}

const LIST_SECTIONS: readonly ListSectionConfig[] = [
  { name: 'department', title: FILTER_SECTION_TITLES.department, label: (value) => labelFrom(DEPARTMENTS, value) },
  { name: 'workMode', title: FILTER_SECTION_TITLES.workMode, label: (value) => labelFrom(WORK_MODES, value) },
  { name: 'location', title: FILTER_SECTION_TITLES.location, label: (value) => value },
  { name: 'jobType', title: FILTER_SECTION_TITLES.jobType, label: (value) => labelFrom(JOB_TYPES, value) },
  { name: 'salary', title: FILTER_SECTION_TITLES.salary, label: (value) => labelFrom(SALARY_BANDS, value) },
  { name: 'stipend', title: FILTER_SECTION_TITLES.stipend, label: (value) => labelFrom(STIPEND_BANDS, value) },
  { name: 'duration', title: FILTER_SECTION_TITLES.duration, label: durationOptionLabel },
  { name: 'skill', title: FILTER_SECTION_TITLES.skill, label: (value) => value },
]

interface JobFilterPanelProps {
  filters: JobFilters | undefined
  isLoading: boolean
  error: unknown
  isRetrying: boolean
  onRetry: () => void
  params: ExploreParams
  onToggle: (name: FilterListName, value: string, selected: boolean) => void
  onExperience: (value: number | null) => void
  onPostedWithin: (value: PostedWithin | null) => void
  onOpenOnly: (checked: boolean) => void
  onClearAll: () => void
  /** Leaves room for the Sheet's close button. */
  inSheet?: boolean
}

interface OptionItem {
  value: string
  label: string
  count?: number
}

function selectedValues(params: ExploreParams, name: FilterListName): string[] {
  const values = params[name] as readonly (string | number)[] | undefined
  return (values ?? []).map(String)
}

/** A shared link may spell a skill or place in another letter case; the server treats them as one. */
function sameValue(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase()
}

function isChosen(selected: readonly string[], value: string): boolean {
  return selected.some((item) => sameValue(item, value))
}

function mergeOptions(options: readonly FilterOption[], selected: readonly string[], labelFor: (value: string) => string): OptionItem[] {
  const merged: OptionItem[] = options.map((option) => ({ value: option.value, label: labelFor(option.value), count: option.count }))
  for (const value of selected) {
    if (merged.some((item) => sameValue(item.value, value))) continue
    merged.push({ value, label: labelFor(value), count: 0 })
  }
  return merged
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = useId()
  const [expanded, setExpanded] = useState(true)

  return (
    <section className="border-b border-border px-4 py-3 last:border-b-0">
      <h3 className="text-sm font-semibold">
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={id}
          onClick={() => setExpanded((value) => !value)}
          className="flex w-full items-center justify-between gap-2 rounded-sm py-0.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span>{title}</span>
          <ChevronDown
            aria-hidden="true"
            className={cn('size-4 shrink-0 text-muted-foreground transition-transform', expanded && 'rotate-180')}
          />
        </button>
      </h3>
      <fieldset id={id} hidden={!expanded} className="min-w-0 border-0 p-0 pt-3">
        <legend className="sr-only">{title}</legend>
        {children}
      </fieldset>
    </section>
  )
}

interface OptionListProps {
  items: readonly OptionItem[]
  selected: readonly string[]
  type: 'checkbox' | 'radio'
  radioName?: string
  onToggle: (value: string, selected: boolean) => void
}

function OptionList({ items, selected, type, radioName, onToggle }: OptionListProps) {
  const [showAll, setShowAll] = useState(false)
  const visible = showAll
    ? items
    : items.filter((item, index) => index < FILTER_OPTIONS_VISIBLE || isChosen(selected, item.value))
  const canExpand = items.length > FILTER_OPTIONS_VISIBLE

  return (
    <>
      <div className="flex flex-col gap-2.5">
        {visible.map((item) => (
          <label key={item.value} className="flex cursor-pointer items-start gap-2 text-sm leading-snug">
            <input
              type={type}
              name={type === 'radio' ? radioName : undefined}
              aria-label={item.count === undefined ? item.label : `${item.label} (${item.count})`}
              checked={isChosen(selected, item.value)}
              onChange={(event) => onToggle(item.value, event.target.checked)}
              className="mt-0.5 size-4 shrink-0 accent-primary max-lg:mt-0 max-lg:size-6"
            />
            <span className="min-w-0 flex-1 break-words text-foreground/90 max-lg:leading-6">{item.label}</span>
            {item.count !== undefined && (
              <span className="shrink-0 text-xs tabular-nums text-muted-foreground">({item.count})</span>
            )}
          </label>
        ))}
      </div>
      {canExpand && (
        <button
          type="button"
          aria-expanded={showAll}
          onClick={() => setShowAll((value) => !value)}
          className="mt-2.5 rounded-sm text-sm font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring max-lg:inline-flex max-lg:min-h-6 max-lg:items-center"
        >
          {showAll ? VIEW_LESS : VIEW_MORE}
        </button>
      )}
    </>
  )
}

function ExperienceSlider({ value, onChange }: { value: number | undefined; onChange: (value: number | null) => void }) {
  const urlPosition = value === undefined ? EXPERIENCE_ANY_POSITION : value
  const [draft, setDraft] = useState(urlPosition)
  const [seen, setSeen] = useState(urlPosition)
  const [sent, setSent] = useState<number | null>(null)

  // Follow the URL (back button, Clear all), except when it only confirms what this slider sent: the person may have
  // moved it again meanwhile, and it must not jump back under their finger.
  if (urlPosition !== seen) {
    setSeen(urlPosition)
    setSent(null)
    if (urlPosition !== sent) setDraft(urlPosition)
  }

  const commit = useCallback(
    (position: number) => {
      const next = position === EXPERIENCE_ANY_POSITION ? null : position
      const current = value === undefined ? null : value
      if (next === current) return
      setSent(position)
      onChange(next)
    },
    [onChange, value],
  )

  useEffect(() => {
    if (draft === urlPosition) return
    const timer = window.setTimeout(() => commit(draft), 400)
    return () => window.clearTimeout(timer)
  }, [draft, urlPosition, commit])

  const draftValue = draft === EXPERIENCE_ANY_POSITION ? null : draft
  const percent = (draft / EXPERIENCE_ANY_POSITION) * 100
  const bubbleLeft = `calc(${percent}% + ${8 - (16 * draft) / EXPERIENCE_ANY_POSITION}px)`
  const release = () => commit(draft)

  return (
    <div className="pt-7">
      <div className="relative mb-1">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -top-7 -translate-x-1/2 rounded-md bg-foreground px-1.5 py-0.5 text-[11px] leading-4 font-medium whitespace-nowrap text-background shadow-sm"
          style={{ left: bubbleLeft }}
        >
          {experienceBubble(draftValue)}
        </span>
        <input
          type="range"
          min={EXPERIENCE_MIN}
          max={EXPERIENCE_ANY_POSITION}
          step={1}
          value={draft}
          aria-label={FILTER_SECTION_TITLES.experience}
          aria-valuetext={experienceValueText(draftValue)}
          onChange={(event) => setDraft(Number(event.target.value))}
          onMouseUp={release}
          onTouchEnd={release}
          onKeyUp={release}
          onBlur={release}
          className="explore-range w-full"
          style={{ '--range-progress': `${percent}%` } as CSSProperties}
        />
      </div>
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>{EXPERIENCE_ZERO}</span>
        <span>{EXPERIENCE_ANY}</span>
      </div>
    </div>
  )
}

/**
 * The Explore filters: header with the applied count and Clear all, "Hide closed jobs", then the sections in the
 * agreed order. Options chosen in a shared link stay visible even when their count is 0.
 */
export function JobFilterPanel({
  filters,
  isLoading,
  error,
  isRetrying,
  onRetry,
  params,
  onToggle,
  onExperience,
  onPostedWithin,
  onOpenOnly,
  onClearAll,
  inSheet = false,
}: JobFilterPanelProps) {
  const postedWithinName = useId()
  const applied = activeFilterCount(params)
  const experienceShown = Boolean(filters && (filters.experience.count > 0 || params.experience !== undefined))

  const listSections = (): ReactNode[] => {
    if (!filters) return []
    const nodes: ReactNode[] = []
    for (const section of LIST_SECTIONS) {
      if (section.name === 'location' && experienceShown) {
        nodes.push(
          <Section key="experience" title={FILTER_SECTION_TITLES.experience}>
            <ExperienceSlider value={params.experience} onChange={onExperience} />
          </Section>,
        )
      }
      const selected = selectedValues(params, section.name)
      const items = mergeOptions(filters[section.name], selected, section.label)
      if (items.length === 0) continue
      nodes.push(
        <Section key={section.name} title={section.title}>
          <OptionList
            items={items}
            selected={selected}
            type="checkbox"
            onToggle={(value, checked) => onToggle(section.name, value, checked)}
          />
        </Section>,
      )
    }
    return nodes
  }

  const postedItems: OptionItem[] = []
  if (filters && (filters.postedWithin.length > 0 || params.postedWithin)) {
    const selected = params.postedWithin ? [params.postedWithin] : []
    const merged = mergeOptions(filters.postedWithin, selected, (value) => labelFrom(POSTED_WITHIN, value))
    postedItems.push({ value: '', label: ANY_TIME }, ...merged)
  }

  return (
    <div className="flex flex-col">
      <div className={cn('flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3', inSheet && 'pr-12')}>
        <h2 className="text-base font-semibold">{FILTERS_HEADING}</h2>
        <div className="flex items-center gap-3">
          <span className="text-xs text-muted-foreground">{appliedLabel(applied)}</span>
          <button
            type="button"
            disabled={applied === 0}
            onClick={onClearAll}
            className="rounded-sm text-xs font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:text-muted-foreground disabled:no-underline max-lg:inline-flex max-lg:min-h-6 max-lg:items-center"
          >
            {CLEAR_ALL}
          </button>
        </div>
      </div>

      {error ? (
        <div className="p-4">
          <ErrorState error={error} title={LOAD_FILTERS_ERROR_TITLE} onRetry={onRetry} isRetrying={isRetrying} />
        </div>
      ) : !filters ? (
        <p className="px-4 py-6 text-sm text-muted-foreground" aria-busy={isLoading || undefined}>
          {FILTERS_LOADING}…
        </p>
      ) : (
        <>
          <div className="border-b border-border px-4 py-3">
            <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
              <input
                type="checkbox"
                aria-label={`${HIDE_CLOSED_JOBS} (${filters.openOnly.count})`}
                checked={Boolean(params.openOnly)}
                onChange={(event) => onOpenOnly(event.target.checked)}
                className="size-4 shrink-0 accent-primary max-lg:size-6"
              />
              <span className="min-w-0 flex-1">{HIDE_CLOSED_JOBS}</span>
              <span className="shrink-0 text-xs tabular-nums text-muted-foreground">({filters.openOnly.count})</span>
            </label>
          </div>
          {listSections()}
          {postedItems.length > 1 && (
            <Section title={FILTER_SECTION_TITLES.postedWithin}>
              <OptionList
                items={postedItems}
                selected={params.postedWithin ? [params.postedWithin] : ['']}
                type="radio"
                radioName={postedWithinName}
                onToggle={(value) => onPostedWithin(value === '' ? null : (value as PostedWithin))}
              />
            </Section>
          )}
        </>
      )}
    </div>
  )
}
