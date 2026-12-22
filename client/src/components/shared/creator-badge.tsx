import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { cn } from '@/lib/utils'
import { isHttpsUrl } from '@/lib/web-url'

interface CreatorBadgeProps {
  /** `null` when the creator's account no longer exists (docs/API.md "Jobs"). */
  creator: { name: string; profilePicture?: string | null } | null
  className?: string
}

function initials(name: string): string {
  const letters = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => Array.from(word)[0] ?? '')
  return letters.join('').toUpperCase() || '?'
}

/** Who shared a job: a small round picture (initials when there is none) and the name, as plain text. */
export function CreatorBadge({ creator, className }: CreatorBadgeProps) {
  const name = creator?.name.trim() || 'Unknown contributor'
  const picture = creator?.profilePicture && isHttpsUrl(creator.profilePicture) ? creator.profilePicture : null

  return (
    <span className={cn('inline-flex max-w-full min-w-0 items-center gap-2', className)}>
      <Avatar size="sm" aria-hidden="true">
        {/* Google's image host can refuse requests that carry a referrer, so none is sent. */}
        {picture && <AvatarImage src={picture} alt="" referrerPolicy="no-referrer" />}
        <AvatarFallback>{creator ? initials(name) : '?'}</AvatarFallback>
      </Avatar>
      <span className="min-w-0 truncate">{name}</span>
    </span>
  )
}
