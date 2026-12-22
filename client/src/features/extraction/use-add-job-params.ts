import { useCallback } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import { usableSharedLink } from '@/features/extraction/shared-link'
import { isPlainHttpUrl } from '@/features/jobs/job-form-schema'
import { isJobId } from '@/features/jobs/jobs-api'

/** What the Add job page shows, as the address says (docs/DECISIONS.md T). */
export type AddJobView =
  /** `/jobs/new`, or `/jobs/new?link=<url>`: the link form, with the shared link filled in when usable. */
  | { kind: 'link'; link: string }
  /** `/jobs/new?task=<id>`: one extraction task, whatever state it is in. The id is not checked here. */
  | { kind: 'task'; id: string }
  /** `/jobs/new?mode=manual&url=<link>`: the form for a job typed in by hand, with the link filled in when it is usable. */
  | { kind: 'manual'; url: string }

/** A task wins over manual mode; a `url` or `link` that is not a plain http(s) address is ignored. */
export function parseAddJobParams(params: URLSearchParams): AddJobView {
  const task = params.get('task')
  if (task) return { kind: 'task', id: task }
  if (params.get('mode') === 'manual') {
    const url = params.get('url') ?? ''
    return { kind: 'manual', url: isPlainHttpUrl(url) ? url : '' }
  }
  return { kind: 'link', link: usableSharedLink(params.get('link')) ?? '' }
}

/** The text a restricted-site refusal left for the manual form, read from the router state; anything else is ignored. */
function noticeFrom(state: unknown): string | null {
  if (typeof state !== 'object' || state === null || !('notice' in state)) return null
  return typeof state.notice === 'string' && state.notice !== '' ? state.notice : null
}

/** Whether a share had no usable link (the `/share` page sent the person on with this state). */
function shareFailedFrom(state: unknown): boolean {
  return typeof state === 'object' && state !== null && 'shareFailed' in state && state.shareFailed === true
}

/** `&community=<id>`: the community whose "Share a job" button led here, kept through every step until the job is added. */
export function communityFromParams(params: URLSearchParams): string | null {
  const id = params.get('community')
  return id !== null && isJobId(id) ? id.toLowerCase() : null
}

/** The view of the Add job page lives in the address, so a reload and the back button keep it. */
export function useAddJobParams() {
  const [searchParams, setSearchParams] = useSearchParams()
  const { state } = useLocation() as { state: unknown }
  const view = parseAddJobParams(searchParams)

  const community = communityFromParams(searchParams)
  const withCommunity = useCallback(
    (next: Record<string, string>) => new URLSearchParams({ ...next, ...(community !== null && { community }) }),
    [community],
  )

  const openLink = useCallback(() => setSearchParams(withCommunity({})), [setSearchParams, withCommunity])
  const openTask = useCallback((id: string) => setSearchParams(withCommunity({ task: id })), [setSearchParams, withCommunity])
  const openManual = useCallback(
    (url: string, notice?: string) => {
      const next = withCommunity({ mode: 'manual', ...(url && { url }) })
      // The sentence rides in the router state, not the address: a shared or bookmarked link never carries it (the
      // browser keeps the state of a history entry, so a reload in the same tab still shows it).
      setSearchParams(next, { state: notice ? { notice } : undefined })
    },
    [setSearchParams, withCommunity],
  )

  return {
    view,
    community,
    notice: view.kind === 'manual' ? noticeFrom(state) : null,
    shareFailed: view.kind === 'link' && shareFailedFrom(state),
    openLink,
    openTask,
    openManual,
  }
}
