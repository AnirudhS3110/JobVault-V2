import { TriangleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ENTER_BY_HAND, TRY_AGAIN } from '@/features/extraction/extraction-copy'
import type { Problem } from '@/features/extraction/extraction-failures'
import { InlineNotice } from '@/features/extraction/inline-notice'

interface StartProblemProps {
  problem: Problem
  onRetry: () => void
  isRetrying: boolean
  /** Only where "Enter it by hand" is not already on screen next to the notice. */
  onEnterByHand?: () => void
}

/**
 * Why a link could not even be handed to the reader: the limit (429), the reader being down (503) or anything else.
 * Trying again is offered unless the limit is the reason.
 */
export function StartProblem({ problem, onRetry, isRetrying, onEnterByHand }: StartProblemProps) {
  const canRetry = problem.kind !== 'limit'
  // The server's sentence for an unavailable reader says it all; the other two have a title and a sentence of ours.
  const title = problem.kind === 'unavailable' ? problem.message : problem.title
  const body = problem.kind === 'unavailable' ? undefined : problem.body
  return (
    <InlineNotice
      icon={TriangleAlert}
      role="alert"
      tone="warning"
      title={title}
      actions={
        onEnterByHand || canRetry ? (
          <>
            {onEnterByHand && (
              <Button type="button" onClick={onEnterByHand}>
                {ENTER_BY_HAND}
              </Button>
            )}
            {canRetry && (
              <Button type="button" variant="outline" onClick={onRetry} disabled={isRetrying}>
                {TRY_AGAIN}
              </Button>
            )}
          </>
        ) : undefined
      }
    >
      {body}
    </InlineNotice>
  )
}
