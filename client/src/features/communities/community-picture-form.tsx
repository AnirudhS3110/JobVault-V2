import { useId, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { deleteCommunityPicture, uploadCommunityPicture } from '@/features/communities/communities-api'
import {
  ADD_PICTURE,
  CHANGE_PICTURE,
  COMMUNITY_PICTURE_HELP,
  COMMUNITY_PICTURE_TITLE,
  PICTURE_INPUT_LABEL,
  PICTURE_REMOVED,
  PICTURE_TOO_LARGE_ERROR,
  PICTURE_TYPE_ERROR,
  PICTURE_UNREADABLE_ERROR,
  PICTURE_UPDATED,
  REMOVE_PICTURE,
} from '@/features/communities/communities-copy'
import { CommunityAvatar } from '@/features/communities/community-avatar'
import type { Community } from '@/features/communities/community-schemas'
import { useCommunityAction } from '@/features/communities/use-communities'
import { cropPicture } from '@/features/communities/crop-picture'

export const COMMUNITY_PICTURE_MAX_SOURCE_BYTES = 10 * 1024 * 1024

const ACCEPTED_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp'])
const ACCEPTED_EXTENSIONS = /\.(jpe?g|png|webp)$/i

type PictureProblem = 'type' | 'too-large' | 'unreadable'

const PROBLEM_MESSAGES: Record<PictureProblem, string> = {
  type: PICTURE_TYPE_ERROR,
  'too-large': PICTURE_TOO_LARGE_ERROR,
  unreadable: PICTURE_UNREADABLE_ERROR,
}

function checkPictureFile(file: File): PictureProblem | null {
  const type = file.type.toLowerCase()
  if (type ? !ACCEPTED_TYPES.has(type) : !ACCEPTED_EXTENSIONS.test(file.name)) return 'type'
  if (file.size > COMMUNITY_PICTURE_MAX_SOURCE_BYTES) return 'too-large'
  if (file.size === 0) return 'unreadable'
  return null
}

/** The admin's picture controls: pick, crop in the browser, upload or remove. */
export function CommunityPictureForm({ community }: { community: Community }) {
  const inputId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const [error, setError] = useState<string | null>(null)
  const [cropping, setCropping] = useState(false)
  const upload = useCommunityAction((blob: Blob) => uploadCommunityPicture(community.id, blob), {
    success: PICTURE_UPDATED,
  })
  const remove = useCommunityAction(() => deleteCommunityPicture(community.id), { success: PICTURE_REMOVED })
  const busy = cropping || upload.isPending || remove.isPending
  const hasPicture = community.pictureVersion !== null

  const choose = async (file: File | null) => {
    if (!file) return
    setError(null)
    const problem = checkPictureFile(file)
    if (problem) {
      setError(PROBLEM_MESSAGES[problem])
      return
    }
    setCropping(true)
    try {
      const picture = await cropPicture(file)
      upload.mutate(picture)
    } catch {
      setError(PROBLEM_MESSAGES.unreadable)
    } finally {
      setCropping(false)
    }
  }

  const removePicture = () => {
    setError(null)
    remove.mutate()
  }

  return (
    <section aria-labelledby={`${inputId}-picture`} className="flex flex-col gap-3">
      <div>
        <h2 id={`${inputId}-picture`} className="text-lg font-semibold">
          {COMMUNITY_PICTURE_TITLE}
        </h2>
        <p className="text-sm text-muted-foreground">{COMMUNITY_PICTURE_HELP}</p>
      </div>
      <div className="flex max-w-xl flex-wrap items-center gap-4 rounded-lg border border-border bg-card p-4">
        <CommunityAvatar community={community} size={80} />
        <div className="flex min-w-0 flex-col items-start gap-2">
          <input
            ref={inputRef}
            id={inputId}
            type="file"
            accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
            aria-label={PICTURE_INPUT_LABEL}
            className="sr-only"
            disabled={busy}
            onChange={(event) => {
              const file = event.target.files?.[0] ?? null
              // Clear the choice so the same file can be picked again after an error.
              event.target.value = ''
              void choose(file)
            }}
          />
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" disabled={busy} onClick={() => inputRef.current?.click()}>
              {hasPicture ? CHANGE_PICTURE : ADD_PICTURE}
            </Button>
            {hasPicture && (
              <Button type="button" variant="ghost" disabled={busy} onClick={removePicture}>
                {REMOVE_PICTURE}
              </Button>
            )}
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </div>
      </div>
    </section>
  )
}
