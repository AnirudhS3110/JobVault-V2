import { Globe, Lock, Users } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import type { Visibility } from '@/types/visibility'

const LOOK = {
  PUBLIC: { icon: Globe, label: 'Public' },
  PRIVATE: { icon: Lock, label: 'Private' },
  COMMUNITY: { icon: Users, label: 'Community' },
} as const

/** Who can see a job, as an outlined pill so it is never mistaken for a tracker status tab. */
export function VisibilityBadge({ visibility, className }: { visibility: Visibility; className?: string }) {
  const { icon: Icon, label } = LOOK[visibility]

  return (
    <Badge variant="outline" data-visibility={visibility} className={className}>
      <Icon aria-hidden="true" />
      {label}
    </Badge>
  )
}
