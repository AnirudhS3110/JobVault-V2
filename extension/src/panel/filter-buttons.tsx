import { useId } from 'react'
import type { FilterGroup } from './use-filters'

export function FilterButtons({ group }: { group: FilterGroup }) {
  const labelId = useId()
  return (
    <div className="filter" role="group" aria-labelledby={labelId}>
      <span id={labelId} className="filter-label">
        {group.label}
      </span>
      <button type="button" aria-pressed={group.all} onClick={group.clear}>
        All
      </button>
      {group.options.map(({ name, count, pressed }) => (
        <button key={name} type="button" aria-pressed={pressed} onClick={() => group.toggle(name)}>
          {name} ({count})
        </button>
      ))}
    </div>
  )
}
