import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { ErrorState } from '@/components/shared/error-state'
import { LoadingSkeleton } from '@/components/shared/loading-skeleton'
import { useCommunities } from '@/features/communities/use-communities'
import {
  COMMUNITIES_LEGEND,
  COMMUNITIES_LOAD_ERROR,
  COMMUNITIES_LOADING,
  COMMUNITIES_NONE,
  COMMUNITIES_NONE_LINK,
} from '@/features/jobs/job-form-copy'
import type { Job } from '@/features/jobs/job-schemas'

interface CommunityPickerProps {
  value: readonly string[]
  onChange: (ids: string[]) => void
  /** Where the job is shared already. These stay on offer even if the person has left or may no longer share there. */
  sharedIn: Job['communities']
  error?: string
}

/** The communities to share a job in: the ones that let this person share, as checkboxes. */
export function CommunityPicker({ value, onChange, sharedIn, error }: CommunityPickerProps) {
  const communities = useCommunities()
  const allowed = communities.data?.communities.filter((community) => community.canShare)
  const options = allowed && [...allowed, ...sharedIn.filter((item) => !allowed.some((community) => community.id === item.id))]

  // A link can ask for a community the person may not share in. It has no checkbox to untick, so it is dropped.
  const kept = options ? value.filter((id) => options.some((option) => option.id === id)) : value
  const hasUnknown = kept.length !== value.length
  useEffect(() => {
    if (hasUnknown) onChange([...kept])
  })

  if (communities.isError) {
    return (
      <ErrorState
        error={communities.error}
        title={COMMUNITIES_LOAD_ERROR}
        onRetry={() => void communities.refetch()}
        isRetrying={communities.isFetching}
      />
    )
  }
  if (!options) return <LoadingSkeleton label={COMMUNITIES_LOADING} count={1} />
  if (options.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        {COMMUNITIES_NONE}{' '}
        <Link to="/communities" className="text-primary underline underline-offset-4">
          {COMMUNITIES_NONE_LINK}
        </Link>
      </p>
    )
  }

  return (
    <fieldset aria-describedby={error ? 'job-communities-error' : undefined} className="flex flex-col gap-2 pl-1">
      <legend className="pb-1 text-sm font-medium">{COMMUNITIES_LEGEND}</legend>
      {options.map(({ id, name }) => (
        <label key={id} className="flex cursor-pointer items-center gap-3">
          <input
            type="checkbox"
            checked={value.includes(id)}
            onChange={(event) => onChange(event.target.checked ? [...value, id] : value.filter((item) => item !== id))}
            className="size-4 shrink-0 accent-primary max-lg:size-6"
          />
          <span className="min-w-0 text-sm wrap-anywhere">{name}</span>
        </label>
      ))}
      {error && (
        <p id="job-communities-error" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </fieldset>
  )
}
