import { http, HttpResponse } from 'msw'

/** An account that tracks nothing. The tracker is the signed-in landing page, so any test that opens `/` needs it. */
export function trackerEmpty() {
  return http.get('*/api/applications', () =>
    HttpResponse.json({
      success: true,
      data: { applications: [], pagination: { page: 1, limit: 50, total: 0, totalPages: 0 } },
    }),
  )
}
