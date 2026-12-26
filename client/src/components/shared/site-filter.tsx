import { Check } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { isJobSite, JOB_SITES, SITE_LABELS, type JobSite } from '@/lib/job-sites'
import { cn } from '@/lib/utils'

export interface SiteOption {
  value: string
  count: number
}

interface SiteFilterProps {
  options: readonly SiteOption[]
  selected: readonly JobSite[]
  onChange: (next: JobSite[]) => void
  label?: string
  className?: string
}

function SiteButton({
  label,
  pressed,
  onClick,
}: {
  label: string
  pressed: boolean
  onClick: () => void
}) {
  return (
    <Button
      type="button"
      size="sm"
      variant={pressed ? 'default' : 'outline'}
      aria-pressed={pressed}
      onClick={onClick}
      className="h-8 gap-1 px-2.5 text-sm"
    >
      {pressed ? <Check aria-hidden="true" className="size-3.5" /> : null}
      {label}
    </Button>
  )
}

/**
 * A labelled row of website toggle buttons: All first, the given options with counts in order,
 * Others last. Several websites can be chosen at once; All clears the choice.
 */
export function SiteFilter({ options, selected, onChange, label = 'Website', className }: SiteFilterProps) {
  if (options.length === 0) return null
  const byValue = new Map<JobSite, SiteOption>()
  for (const option of options) {
    if (isJobSite(option.value)) byValue.set(option.value, option)
  }
  const ordered: SiteOption[] = []
  for (const site of JOB_SITES) {
    if (site !== 'OTHER' && byValue.has(site)) ordered.push(byValue.get(site)!)
  }
  const other = byValue.get('OTHER')
  if (other) ordered.push(other)
  if (ordered.length === 0) return null

  const chosen = new Set(selected.filter(isJobSite))
  const allPressed = chosen.size === 0
  const toggle = (site: JobSite) => {
    const next = new Set(chosen)
    if (next.has(site)) next.delete(site)
    else next.add(site)
    onChange(JOB_SITES.filter((candidate) => next.has(candidate)))
  }

  return (
    <fieldset className={cn('min-w-0 max-w-full border-0 p-0', className)}>
      <legend className="mb-2 w-full text-sm font-medium text-muted-foreground">{label}</legend>
      <div className="flex flex-wrap gap-2">
        <SiteButton label="All" pressed={allPressed} onClick={() => onChange([])} />
        {ordered.map((option) => {
          const site = option.value as JobSite
          return (
            <SiteButton
              key={site}
              label={`${SITE_LABELS[site]} (${option.count})`}
              pressed={chosen.has(site)}
              onClick={() => toggle(site)}
            />
          )
        })}
      </div>
    </fieldset>
  )
}
