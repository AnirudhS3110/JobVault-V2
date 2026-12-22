import type { QueryClient } from '@tanstack/react-query'
import { applicationKeys } from '@/features/applications/applications-api'
import { jobKeys } from '@/features/jobs/jobs-api'

/** Every tracker change has a mutation key that starts with this, so changes in flight can be counted. */
export const TRACKER_MUTATION = 'applications'

/**
 * A change to a record changes the job's badge on Explore and both lanes (docs/FRONTEND_ROADMAP.md
 * section 3), so both are reloaded after every change, whether it worked or not. When another tracker change
 * is still in flight the reload waits for it: a reload now would show that change undone, and the last one to finish
 * reloads for everybody.
 */
export function invalidateTracker(queryClient: QueryClient) {
  if (queryClient.isMutating({ mutationKey: [TRACKER_MUTATION] }) > 1) return
  void queryClient.invalidateQueries({ queryKey: jobKeys.all })
  void queryClient.invalidateQueries({ queryKey: applicationKeys.all })
}
