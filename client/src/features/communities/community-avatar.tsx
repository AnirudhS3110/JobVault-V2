import { useState } from 'react'
import { communityPictureUrl } from '@/features/communities/communities-api'
import type { Community } from '@/features/communities/community-schemas'
import { cn } from '@/lib/utils'

type AvatarSize = 52 | 56 | 80

const SIZE_CLASSES: Record<AvatarSize, string> = {
  52: 'size-[52px] text-lg',
  56: 'size-14 text-xl',
  80: 'size-20 text-2xl',
}

// Whole class names so Tailwind includes them; every pair is an existing light/dark status token pair.
const INITIAL_STYLES = [
  'bg-status-saved text-status-saved-foreground',
  'bg-status-applied text-status-applied-foreground',
  'bg-status-assessment text-status-assessment-foreground',
  'bg-status-interview text-status-interview-foreground',
  'bg-status-offer text-status-offer-foreground',
  'bg-status-rejected text-status-rejected-foreground',
  'bg-status-withdrawn text-status-withdrawn-foreground',
] as const

function initials(name: string): string {
  const letters = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => Array.from(word)[0] ?? '')
  return letters.join('').toUpperCase() || '?'
}

/** Stable for an id, so a community keeps the same colours in every list and visit. */
function styleFor(id: string): (typeof INITIAL_STYLES)[number] {
  let hash = 0
  for (const character of id) hash = (hash * 31 + character.charCodeAt(0)) % 1_000_003
  return INITIAL_STYLES[hash % INITIAL_STYLES.length]!
}

interface CommunityAvatarProps {
  community: Pick<Community, 'id' | 'name' | 'pictureVersion'>
  size?: AvatarSize
}

/**
 * A community's round picture, or coloured initials when it has none or the picture fails to load. Decorative: the
 * community name is always written beside it.
 */
export function CommunityAvatar({ community, size = 52 }: CommunityAvatarProps) {
  const source = communityPictureUrl(community)
  const [failedSource, setFailedSource] = useState<string | null>(null)
  const showPicture = source !== null && failedSource !== source

  return (
    <div
      aria-hidden="true"
      className={cn(
        'flex shrink-0 items-center justify-center overflow-hidden rounded-full font-semibold select-none',
        SIZE_CLASSES[size],
        !showPicture && styleFor(community.id),
      )}
    >
      {showPicture ? (
        <img
          src={source}
          alt=""
          className="size-full object-cover"
          onError={() => setFailedSource(source)}
        />
      ) : (
        initials(community.name)
      )}
    </div>
  )
}
