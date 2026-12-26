import { LogoMark } from '@/layouts/logo-mark'
import { cn } from '@/lib/utils'

/** The product name in the serif face, the only place besides page titles that uses it. */
export function Wordmark({ className, markOnly = false }: { className?: string; markOnly?: boolean }) {
  if (markOnly) {
    return (
      <span className={cn('inline-flex items-center justify-center', className)}>
        <LogoMark className="size-7 shrink-0" />
        <span className="sr-only">JobVault</span>
      </span>
    )
  }
  return (
    <span className={cn('inline-flex items-center gap-2 font-heading text-xl font-semibold tracking-tight', className)}>
      <LogoMark className="size-7 shrink-0" />
      JobVault
    </span>
  )
}
