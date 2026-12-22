import { cn } from '@/lib/utils'

interface CountBubbleProps {
  count: number
  className?: string
}

/**
 * A small pill with a number on the primary colour. Decorative: pair it with visible context or screen-reader text.
 * Nothing is drawn for zero, and counts above 99 read "99+".
 */
export function CountBubble({ count, className }: CountBubbleProps) {
  if (count <= 0) return null
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex min-w-5 shrink-0 items-center justify-center rounded-full bg-primary px-1.5 text-xs leading-5 font-semibold text-primary-foreground tabular-nums',
        className,
      )}
    >
      {count > 99 ? '99+' : count}
    </span>
  )
}
