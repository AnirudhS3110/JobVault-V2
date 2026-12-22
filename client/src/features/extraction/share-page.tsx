import { useEffect } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { forgetSharedLink } from '@/features/extraction/pending-share'
import { addJobLinkPath, SHARE_NOTHING_STATE, sharedLinkFromSearch } from '@/features/extraction/shared-link'

/**
 * Android's share sheet lands here. It never starts reading the shared link: it only forwards it to
 * the Add job page, where the person chooses to read it. With no usable link it goes to the page,
 * which says nothing usable was shared.
 */
export function SharePage() {
  const { search } = useLocation()
  const link = sharedLinkFromSearch(search)

  useEffect(() => {
    // A direct share while signed in supersedes any older shared link kept from before sign-in.
    forgetSharedLink()
  }, [])

  if (link !== null) return <Navigate to={addJobLinkPath(link)} replace />
  return <Navigate to="/jobs/new" replace state={SHARE_NOTHING_STATE} />
}
