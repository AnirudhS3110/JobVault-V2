import { LoadingSkeleton } from '@/components/shared/loading-skeleton'
import { Button } from '@/components/ui/button'
import { AiKeyCard } from '@/features/ai-key/ai-key-card'
import { useAiKey } from '@/features/ai-key/use-ai-key'
import { ENTER_BY_HAND, LINKS_UNAVAILABLE, LOADING_KEY_LABEL } from '@/features/extraction/extraction-copy'
import type { Problem } from '@/features/extraction/extraction-failures'
import { StartProblem } from '@/features/extraction/start-problem'
import { UrlForm } from '@/features/extraction/url-form'
import { isPlainHttpUrl } from '@/features/jobs/job-form-schema'

interface LinkStepProps {
  /** The link typed so far. It outlives the box, so it is still there after a key is saved. */
  linkDraft: string
  onLinkChange: (url: string) => void
  /** Starts reading the checked, trimmed link. */
  onSubmit: (url: string) => void
  isSubmitting: boolean
  /** The server's complaint about the link, shown on the field until the person edits it. */
  serverError?: string
  problem: Problem | null
  onRetry: () => void
  /** Opens the manual form; the link typed so far comes along when it is usable. */
  onEnterByHand: (url: string) => void
}

/**
 * The first step: a link box when a working Gemini key is saved, the card to add one when not (reading a link needs
 * the person's own key). Entering the job by hand never needs a key, so it is on screen in every case. While the key
 * state is unknown the page waits; if it cannot be loaded the box shows anyway, because the server decides.
 */
export function LinkStep({ linkDraft, onLinkChange, onSubmit, isSubmitting, serverError, problem, onRetry, onEnterByHand }: LinkStepProps) {
  const { data: keyState, isPending } = useAiKey()
  const typedUrl = () => (isPlainHttpUrl(linkDraft.trim()) ? linkDraft.trim() : '')

  if (isPending) return <LoadingSkeleton label={LOADING_KEY_LABEL} count={2} />

  if (keyState && !keyState.available) {
    return (
      <div className="flex max-w-2xl flex-col items-start gap-3">
        <p className="text-muted-foreground">{LINKS_UNAVAILABLE}</p>
        <Button type="button" variant="outline" onClick={() => onEnterByHand(typedUrl())}>
          {ENTER_BY_HAND}
        </Button>
      </div>
    )
  }

  if (keyState && keyState.key?.status !== 'ACTIVE') {
    return (
      <div className="flex flex-col items-start gap-4">
        <AiKeyCard state={keyState} />
        <Button type="button" variant="outline" onClick={() => onEnterByHand(typedUrl())}>
          {ENTER_BY_HAND}
        </Button>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      {problem && <StartProblem problem={problem} onRetry={onRetry} isRetrying={isSubmitting} />}
      <UrlForm
        defaultUrl={linkDraft}
        onSubmit={onSubmit}
        isSubmitting={isSubmitting}
        serverError={serverError}
        onEdit={onLinkChange}
        onEnterByHand={onEnterByHand}
      />
    </div>
  )
}
