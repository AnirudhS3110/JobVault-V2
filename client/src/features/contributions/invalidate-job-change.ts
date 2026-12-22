import type { QueryClient } from '@tanstack/react-query'
import { applicationKeys } from '@/features/applications/applications-api'
import { contactKeys } from '@/features/contacts/contacts-api'
import { dashboardKeys } from '@/features/dashboard/dashboard-api'
import { jobKeys } from '@/features/jobs/jobs-api'

/**
 * A change to a job changes more than the job: Explore and the lists of jobs, the dashboard counts ("jobs
 * contributed"), the HR contacts built from jobs and the tracker of everyone who saved it, whose cards say "hidden by
 * the poster" or "removed" once it is private or deleted (docs/FRONTEND_ROADMAP.md section 3). All of them are
 * reloaded after every change, whether it worked or not, so the screen never keeps a guess.
 */
export function invalidateJobChange(queryClient: QueryClient) {
  void queryClient.invalidateQueries({ queryKey: jobKeys.all })
  void queryClient.invalidateQueries({ queryKey: contactKeys.all })
  void queryClient.invalidateQueries({ queryKey: applicationKeys.all })
  void queryClient.invalidateQueries({ queryKey: dashboardKeys.all })
}
