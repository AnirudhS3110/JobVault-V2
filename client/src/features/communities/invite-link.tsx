import { useId, useState } from 'react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/shared/confirm-dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { resetInviteCode } from '@/features/communities/communities-api'
import {
  COPY_FAILED,
  COPY_LINK,
  INVITE_DESCRIPTION,
  INVITE_LINK_LABEL,
  INVITE_TITLE,
  LINK_COPIED,
  LINK_RESET,
  RESET_DESCRIPTION,
  RESET_LINK,
  RESET_TITLE,
} from '@/features/communities/communities-copy'
import { invitePath } from '@/features/communities/pending-invite'
import { useCommunityAction } from '@/features/communities/use-communities'

/** The link people use to ask to join, to copy into a chat, and a way to make a leaked one useless. */
export function InviteLink({ communityId, code }: { communityId: string; code: string }) {
  const id = useId()
  const [resetOpen, setResetOpen] = useState(false)
  const reset = useCommunityAction(() => resetInviteCode(communityId), { success: LINK_RESET })
  const link = `${window.location.origin}${invitePath(code)}`

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link)
      toast.success(LINK_COPIED)
    } catch {
      // No permission, or a page without https: the field is there to copy from by hand.
      toast.error(COPY_FAILED)
    }
  }

  return (
    <section aria-labelledby={`${id}-title`} className="flex flex-col gap-3 rounded-lg border border-border bg-card p-5">
      <div>
        <h2 id={`${id}-title`} className="text-lg font-semibold">
          {INVITE_TITLE}
        </h2>
        <p className="text-sm text-muted-foreground">{INVITE_DESCRIPTION}</p>
      </div>
      <Label htmlFor={`${id}-link`} className="sr-only">
        {INVITE_LINK_LABEL}
      </Label>
      <div className="flex flex-wrap items-center gap-2">
        <Input id={`${id}-link`} readOnly value={link} onFocus={(event) => event.target.select()} className="min-w-0 flex-1 basis-64" />
        <Button onClick={() => void copy()}>{COPY_LINK}</Button>
        <Button variant="outline" onClick={() => setResetOpen(true)}>
          {RESET_LINK}
        </Button>
      </div>
      <ConfirmDialog
        open={resetOpen}
        onOpenChange={setResetOpen}
        title={RESET_TITLE}
        description={RESET_DESCRIPTION}
        confirmLabel={RESET_LINK}
        isPending={reset.isPending}
        onConfirm={() => reset.mutate(undefined, { onSuccess: () => setResetOpen(false) })}
      />
    </section>
  )
}
