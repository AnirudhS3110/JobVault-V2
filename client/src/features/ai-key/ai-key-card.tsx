import { Sparkles, TriangleAlert } from 'lucide-react'
import { useId } from 'react'
import type { AiKeyState } from '@/features/ai-key/ai-key-api'
import { OFFER_BODY, OFFER_TITLE, REJECTED_BODY, REJECTED_TITLE } from '@/features/ai-key/ai-key-copy'
import { AiKeyForm } from '@/features/ai-key/ai-key-form'
import { useAiKey } from '@/features/ai-key/use-ai-key'
import { cn } from '@/lib/utils'

/**
 * Invites the person to add a key, or to replace one Google refused. Nothing when their key works or the server cannot
 * store keys, and nothing while that is unknown: AI help is an extra, so it never blocks or alarms.
 */
export function AiKeyCard({ state }: { state: AiKeyState | undefined }) {
  const titleId = useId()
  if (!state?.available || state.key?.status === 'ACTIVE') return null

  const rejected = state.key?.status === 'REJECTED'
  const Icon = rejected ? TriangleAlert : Sparkles
  return (
    <section
      aria-labelledby={titleId}
      className={cn('flex max-w-2xl flex-col gap-4 rounded-lg border bg-card p-5 sm:p-6', rejected ? 'border-destructive/40' : 'border-border')}
    >
      <div className="flex items-start gap-2.5">
        <Icon aria-hidden="true" className={cn('mt-1 size-4 shrink-0', rejected ? 'text-destructive' : 'text-muted-foreground')} />
        <div className="flex min-w-0 flex-col gap-1">
          <h2 id={titleId} className="font-sans text-base font-medium">
            {rejected ? REJECTED_TITLE : OFFER_TITLE}
          </h2>
          <p className="text-sm text-muted-foreground">{rejected ? REJECTED_BODY : OFFER_BODY}</p>
        </div>
      </div>
      <AiKeyForm />
    </section>
  )
}

/** The card for a page that does not need the state itself. */
export function AiKeyOffer() {
  return <AiKeyCard state={useAiKey().data} />
}
