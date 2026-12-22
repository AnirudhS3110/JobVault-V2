interface SkillListProps {
  skills: readonly string[]
  /** Shows the first few and "+N more" for the rest (the list card); the detail shows all. */
  max?: number
  /** `chips` are quiet tags; `dots` are a compact list separated by middle dots. */
  variant?: 'chips' | 'dots'
}

/** Skills as small plain chips, or as a compact dot-separated list on a job card. */
export function SkillList({ skills, max, variant = 'chips' }: SkillListProps) {
  if (skills.length === 0) return null
  const shown = max === undefined ? skills : skills.slice(0, max)
  const hidden = skills.length - shown.length

  if (variant === 'dots') {
    return (
      <ul aria-label="Skills" className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
        {shown.map((skill, index) => (
          <li key={skill} className="flex min-w-0 items-center gap-2">
            {index > 0 && (
              <span aria-hidden="true" className="text-border">
                •
              </span>
            )}
            <span className="break-words">{skill}</span>
          </li>
        ))}
        {hidden > 0 && (
          <li className="flex items-center gap-2">
            {shown.length > 0 && (
              <span aria-hidden="true" className="text-border">
                •
              </span>
            )}
            <span>+{hidden} more</span>
          </li>
        )}
      </ul>
    )
  }

  return (
    <ul aria-label="Skills" className="flex flex-wrap gap-1.5">
      {shown.map((skill) => (
        <li key={skill} className="max-w-full truncate rounded-sm bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
          {skill}
        </li>
      ))}
      {hidden > 0 && <li className="px-1 py-0.5 text-xs text-muted-foreground">+{hidden} more</li>}
    </ul>
  )
}
