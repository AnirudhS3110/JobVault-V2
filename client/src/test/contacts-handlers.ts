import { http, HttpResponse } from 'msw'
import type { ContactCompany, ContactJob } from '@/features/contacts/contacts-api'
import { serverErrorEnvelope } from '@/test/jobs-handlers'

// Bodies follow docs/API.md "Contacts". Ids are 24 hex characters, as the server issues them.

export const CONTACTS_JOB_ID = '665f1c2e9b1e8a0012345678'

export function makeContactJob(overrides: Partial<ContactJob> = {}): ContactJob {
  return {
    id: CONTACTS_JOB_ID,
    title: 'Backend Engineer',
    visibility: 'PUBLIC',
    communities: [],
    ...overrides,
  }
}

export function makeContactCompany(overrides: Partial<ContactCompany> = {}): ContactCompany {
  return {
    company: 'Acme Technologies',
    emails: ['careers@acme.example'],
    phones: ['+91 98765 43210'],
    jobs: [makeContactJob()],
    jobCount: 1,
    ...overrides,
  }
}

/**
 * A small in-memory version of `GET /api/contacts`: filters companies by part of their name, ignoring case, literally,
 * and pages them. Every request URL is recorded in `requests`. Override it in a test with `server.use(...)` placed
 * after these handlers.
 */
export function fakeContactsServer(
  companies: readonly ContactCompany[],
  { beforeResponse }: { beforeResponse?: (url: URL) => Promise<void> | void } = {},
) {
  const requests: URL[] = []
  const handlers = [
    http.get('*/api/contacts', async ({ request }) => {
      const url = new URL(request.url)
      requests.push(url)
      await beforeResponse?.(url)
      const q = (url.searchParams.get('q') ?? '').trim().toLowerCase()
      const page = Number(url.searchParams.get('page') ?? 1)
      const limit = Number(url.searchParams.get('limit') ?? 20)
      const matching = q ? companies.filter((company) => company.company.toLowerCase().includes(q)) : companies
      const total = matching.length
      const totalPages = Math.ceil(total / limit)
      const pageItems = page > totalPages ? [] : matching.slice((page - 1) * limit, page * limit)
      return HttpResponse.json({
        success: true,
        data: { companies: pageItems, pagination: { page, limit, total, totalPages } },
      })
    }),
  ]
  return { handlers, requests }
}

export function contactsFail() {
  return http.get('*/api/contacts', () => serverErrorEnvelope())
}
