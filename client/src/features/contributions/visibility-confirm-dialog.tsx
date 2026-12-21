import { ConfirmDialog } from '@/components/shared/confirm-dialog'
import {
  MAKE_COMMUNITY,
  MAKE_COMMUNITY_DESCRIPTION,
  MAKE_PRIVATE,
  MAKE_PRIVATE_DESCRIPTION,
  MAKE_PUBLIC,
  MAKE_PUBLIC_DESCRIPTION,
  makeCommunityTitle,
  makePrivateTitle,
  makePublicTitle,
} from '@/features/contributions/contributions-copy'
import type { Visibility } from '@/types/visibility'

const WORDS: Record<Visibility, { title: (jobTitle: string) => string; description: string; confirm: string }> = {
  PUBLIC: { title: makePublicTitle, description: MAKE_PUBLIC_DESCRIPTION, confirm: MAKE_PUBLIC },
  PRIVATE: { title: makePrivateTitle, description: MAKE_PRIVATE_DESCRIPTION, confirm: MAKE_PRIVATE },
  COMMUNITY: { title: makeCommunityTitle, description: MAKE_COMMUNITY_DESCRIPTION, confirm: MAKE_COMMUNITY },
}

interface VisibilityConfirmDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  jobTitle: string
  /** The visibility the job would get. */
  target: Visibility
  isPending?: boolean
  onConfirm: () => void
}

/**
 * Asks before who can see a job changes, and says what that does to other people: someone who tracks it and can no longer
 * see it is told so in their tracker; going public puts it in front of everyone who is signed in.
 */
export function VisibilityConfirmDialog({ open, onOpenChange, jobTitle, target, isPending, onConfirm }: VisibilityConfirmDialogProps) {
  const words = WORDS[target]
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={words.title(jobTitle)}
      description={words.description}
      confirmLabel={words.confirm}
      isPending={isPending}
      onConfirm={onConfirm}
    />
  )
}
