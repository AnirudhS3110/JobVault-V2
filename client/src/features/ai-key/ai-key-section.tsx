import { TriangleAlert } from 'lucide-react'
import { useRef, useState } from 'react'
import { ConfirmDialog } from '@/components/shared/confirm-dialog'
import { Button } from '@/components/ui/button'
import type { SavedAiKey } from '@/features/ai-key/ai-key-api'
import {
  CANCEL_REPLACE,
  KEY_LABEL,
  KEY_WORKING,
  PROFILE_OFFER_BODY,
  REJECTED_BODY,
  REJECTED_TITLE,
  REMOVE_BODY,
  REMOVE_KEY,
  REMOVE_TITLE,
  REPLACE_KEY,
  savedOn,
  SECTION_LOAD_FAILED,
  SECTION_TITLE,
  TRY_AGAIN,
} from '@/features/ai-key/ai-key-copy'
import { AiKeyForm } from '@/features/ai-key/ai-key-form'
import { useAiKey, useDeleteAiKey } from '@/features/ai-key/use-ai-key'
import { InlineNotice } from '@/features/extraction/inline-notice'
import { describeError } from '@/lib/describe-error'
import { formatDate } from '@/lib/format-date'

function SavedKey({ saved, onRemove }: { saved: SavedAiKey; onRemove: () => void }) {
  // Holds the date of the key being replaced, so the form closes by itself once a newer key is saved.
  const [replacing, setReplacing] = useState<string | null>(null)
  const isReplacing = replacing === saved.savedAt
  const date = formatDate(saved.savedAt)

  return (
    <div className="flex flex-col gap-4">
      <div>
        <p>
          {KEY_LABEL} <span className="font-mono">•••• {saved.lastFour}</span>
        </p>
        {date && <p className="text-sm text-muted-foreground">{savedOn(date)}</p>}
      </div>
      {saved.status === 'REJECTED' ? (
        <InlineNotice icon={TriangleAlert} tone="warning" title={REJECTED_TITLE}>
          {REJECTED_BODY}
        </InlineNotice>
      ) : (
        <p className="text-sm text-muted-foreground">{KEY_WORKING}</p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" aria-expanded={isReplacing} onClick={() => setReplacing(isReplacing ? null : saved.savedAt)}>
          {isReplacing ? CANCEL_REPLACE : REPLACE_KEY}
        </Button>
        <Button type="button" variant="outline" onClick={onRemove}>
          {REMOVE_KEY}
        </Button>
      </div>
      {isReplacing && <AiKeyForm />}
    </div>
  )
}

/** The person's Gemini key on the profile page: add, replace or remove it. Absent when the server cannot store keys. */
export function AiKeySection() {
  const aiKey = useAiKey()
  const remove = useDeleteAiKey()
  const [confirming, setConfirming] = useState(false)
  const headingRef = useRef<HTMLHeadingElement>(null)

  if (aiKey.data ? !aiKey.data.available : !aiKey.isError) return null
  const saved = aiKey.data?.key

  return (
    <section aria-labelledby="ai-key-title" className="mt-8 flex max-w-xl flex-col gap-4 rounded-lg border bg-card p-6 text-card-foreground">
      <h2 id="ai-key-title" ref={headingRef} tabIndex={-1} className="text-xl font-semibold outline-none">
        {SECTION_TITLE}
      </h2>
      {!aiKey.data ? (
        <InlineNotice
          icon={TriangleAlert}
          role="alert"
          tone="warning"
          title={SECTION_LOAD_FAILED}
          actions={
            <Button type="button" variant="outline" disabled={aiKey.isFetching} onClick={() => void aiKey.refetch()}>
              {TRY_AGAIN}
            </Button>
          }
        >
          {describeError(aiKey.error)}
        </InlineNotice>
      ) : saved ? (
        <SavedKey saved={saved} onRemove={() => setConfirming(true)} />
      ) : (
        <>
          <p className="text-sm text-muted-foreground">{PROFILE_OFFER_BODY}</p>
          <AiKeyForm />
        </>
      )}
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={REMOVE_TITLE}
        description={REMOVE_BODY}
        confirmLabel={REMOVE_KEY}
        destructive
        isPending={remove.isPending}
        onConfirm={() => remove.mutate(undefined, { onSuccess: () => setConfirming(false) })}
        // The button that opened the question is gone once the key is removed.
        returnFocusRef={headingRef}
      />
    </section>
  )
}
