import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

interface PageHeaderProps {
  title: string
  description?: ReactNode
  /** Buttons for the page, shown at the right on wide screens and below the title on narrow ones. */
  actions?: ReactNode
  /** A decorative picture before the title. */
  media?: ReactNode
  className?: string
}

/** The `h1` of a page (the only serif text besides the wordmark), with an optional line of context and actions. */
export function PageHeader({ title, description, actions, media, className }: PageHeaderProps) {
  return (
    <header className={cn('flex flex-wrap items-end justify-between gap-x-6 gap-y-3 pb-6', className)}>
      <div className="flex min-w-0 max-w-prose items-center gap-4">
        {media}
        <div className="min-w-0">
          <h1 className="font-heading text-3xl font-semibold tracking-tight text-balance wrap-anywhere">{title}</h1>
          {description && <p className="mt-1.5 text-muted-foreground">{description}</p>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  )
}
