import type { QueryClient } from '@tanstack/react-query'
import { contactKeys } from '@/features/contacts/contacts-api'
import { dashboardKeys } from '@/features/dashboard/dashboard-api'
import { jobKeys } from '@/features/jobs/jobs-api'

/** A new job changes Explore, My contributions, the HR contacts and the dashboard's "jobs contributed" (docs/FRONTEND_ROADMAP.md section 3). */
export function invalidateAfterJobAdded(queryClient: QueryClient): void {
  void queryClient.invalidateQueries({ queryKey: jobKeys.all })
  void queryClient.invalidateQueries({ queryKey: contactKeys.all })
  void queryClient.invalidateQueries({ queryKey: dashboardKeys.all })
}
