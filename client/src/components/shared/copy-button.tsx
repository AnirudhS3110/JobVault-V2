import { Check, Copy } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'

const COPIED_MS = 2000
const COPY_FAILED = "Couldn't copy. Select the text and copy it yourself."

interface CopyButtonProps {
  value: string
  variant: 'inline' | 'chip'
}

/**
 * A real button that copies its value as shown. After it copies, it shows a tick (and "Copied" on a chip) for 2
 * seconds without moving any text around it, and says "Copied" to screen readers. A refused clipboard is a toast.
 * The value is always plain text.
 */
export function CopyButton({ value, variant }: CopyButtonProps) {
  const [copied, setCopied] = useState(false)
  const timer = useRef<number | null>(null)

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current)
    },
    [],
  )

  const copy = async () => {
    try {
      if (!navigator.clipboard) throw new Error('Clipboard unavailable')
      await navigator.clipboard.writeText(value)
      setCopied(true)
      if (timer.current !== null) window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => {
        setCopied(false)
        timer.current = null
      }, COPIED_MS)
    } catch {
      toast.error(COPY_FAILED)
    }
  }

  const label = copied ? `Copy ${value} (Copied)` : `Copy ${value}`

  if (variant === 'inline') {
    return (
      <>
        <button
          type="button"
          aria-label={label}
          data-copied={copied ? 'true' : 'false'}
          onClick={() => void copy()}
          className="inline cursor-pointer rounded-sm border-b border-dashed border-primary/60 text-left align-baseline text-primary select-text transition-colors outline-none selection:bg-primary selection:text-primary-foreground hover:border-primary hover:text-primary/80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <span aria-hidden="true" className="wrap-anywhere">
            {value}
          </span>
          {copied ? (
            <Check aria-hidden="true" data-icon="check" className="ml-1 inline size-3.5 align-[-0.125em]" />
          ) : (
            <Copy aria-hidden="true" data-icon="copy" className="ml-1 inline size-3.5 align-[-0.125em]" />
          )}
        </button>
        <span aria-live="polite" aria-atomic="true" className="sr-only select-none">
          {copied ? 'Copied' : ''}
        </span>
      </>
    )
  }

  return (
    <>
      <button
        type="button"
        aria-label={label}
        data-copied={copied ? 'true' : 'false'}
        onClick={() => void copy()}
        className={cn(
          'inline-flex max-w-full min-w-0 cursor-pointer items-center rounded-lg border px-2.5 py-1 text-left text-sm transition-colors outline-none selection:bg-primary selection:text-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
          copied ? 'border-primary font-medium text-primary' : 'border-border bg-background text-foreground hover:bg-muted/60',
        )}
      >
        <span aria-hidden="true" className="grid min-w-0 max-w-full grid-cols-[minmax(0,1fr)]">
          <span className={cn('col-start-1 row-start-1 inline-flex min-w-0 items-center gap-1.5', copied && 'invisible')}>
            <span className="min-w-0 wrap-anywhere">{value}</span>
            <Copy data-icon="copy" className="size-3.5 shrink-0" />
          </span>
          <span className={cn('col-start-1 row-start-1 inline-flex items-center gap-1.5 whitespace-nowrap', !copied && 'invisible')}>
            <Check data-icon="check" className="size-3.5 shrink-0" />
            <span>Copied</span>
          </span>
        </span>
      </button>
      <span aria-live="polite" aria-atomic="true" className="sr-only select-none">
        {copied ? 'Copied' : ''}
      </span>
    </>
  )
}
