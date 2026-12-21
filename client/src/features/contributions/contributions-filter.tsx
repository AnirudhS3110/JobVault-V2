import { useId } from 'react'
import type { VisibilityFilter } from '@/features/contributions/contributions-api'
import { FILTER_LABEL, FILTER_OPTIONS } from '@/features/contributions/contributions-copy'

interface ContributionsFilterProps {
  value: VisibilityFilter
  onChange: (value: VisibilityFilter) => void
}

/**
 * All, or one visibility, as one group of radio buttons drawn as a segmented control: arrow keys move between the
 * options, and the choice is exactly one, so a radio group says it better than toggle buttons.
 */
export function ContributionsFilter({ value, onChange }: ContributionsFilterProps) {
  const name = useId()
  return (
    <fieldset className="min-w-0">
      <legend className="sr-only">{FILTER_LABEL}</legend>
      <div className="inline-flex rounded-lg bg-muted p-0.5">
        {FILTER_OPTIONS.map((option) => (
          <label key={option.value} className="relative cursor-pointer">
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
              className="peer sr-only"
            />
            <span className="block rounded-md px-3.5 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground peer-checked:bg-card peer-checked:text-foreground peer-checked:ring-1 peer-checked:ring-border peer-focus-visible:ring-3 peer-focus-visible:ring-ring/50">
              {option.label}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}
