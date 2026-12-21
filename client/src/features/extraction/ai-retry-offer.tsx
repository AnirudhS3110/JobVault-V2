import { Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { AiKeyCard } from '@/features/ai-key/ai-key-card'
import { READ_AGAIN, READ_AGAIN_BODY, READ_AGAIN_TITLE } from '@/features/ai-key/ai-key-copy'
import { useAiKey } from '@/features/ai-key/use-ai-key'
import type { ExtractionTask } from '@/features/extraction/extraction-schemas'
import { InlineNotice } from '@/features/extraction/inline-notice'

interface AiRetryOfferProps {
  task: Pick<ExtractionTask, 'createdAt'>
  /** Reads the same link again, as a new task. */
  onReadAgain: () => void
  isStarting: boolean
}

/**
 * For a draft with gaps that AI did not help with. Without a working key: the card to add one. With a key saved after
 * the page was read: a button to read it again. With an older key AI was already asked, so there is nothing to offer.
 */
export function AiRetryOffer({ task, onReadAgain, isStarting }: AiRetryOfferProps) {
  const { data } = useAiKey()
  if (!data?.available) return null
  if (data.key?.status !== 'ACTIVE') return <AiKeyCard state={data} />
  if (Date.parse(data.key.savedAt) <= Date.parse(task.createdAt)) return null

  return (
    <InlineNotice
      icon={Sparkles}
      title={READ_AGAIN_TITLE}
      actions={
        <Button type="button" variant="outline" onClick={onReadAgain} disabled={isStarting}>
          {READ_AGAIN}
        </Button>
      }
    >
      {READ_AGAIN_BODY}
    </InlineNotice>
  )
}
