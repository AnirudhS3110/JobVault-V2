import { z } from 'zod'
import { paginationSchema } from '@/types/pagination'
import { VISIBILITIES } from '@/types/visibility'
import { apiGet } from '@/services/api-client'
import { parseResponse } from '@/services/parse-response'

// The list of contacts per company from `GET /api/contacts` (docs/API.md "Contacts").

/** Companies per page: the server's default. */
export const CONTACTS_PAGE_SIZE = 20

export interface ContactsParams {
  /** Search text, already trimmed and at most 100 characters; empty means no search. */
  q: string
  /** Starts at 1. */
  page: number
}

const contactJobSchema = z.object({
  id: z.string(),
  title: z.string(),
  visibility: z.enum(VISIBILITIES),
  communities: z.array(z.object({ id: z.string(), name: z.string() })).default([]),
})
export type ContactJob = z.infer<typeof contactJobSchema>

const contactCompanySchema = z.object({
  company: z.string(),
  emails: z.array(z.string()),
  phones: z.array(z.string()),
  jobs: z.array(contactJobSchema),
  jobCount: z.number(),
})
export type ContactCompany = z.infer<typeof contactCompanySchema>

export const contactsResponseSchema = z.object({
  companies: z.array(contactCompanySchema),
  pagination: paginationSchema,
})
export type ContactsResponse = z.infer<typeof contactsResponseSchema>

export const contactKeys = {
  all: ['contacts'] as const,
  list: (params: ContactsParams) => ['contacts', 'list', params] as const,
}

export async function fetchContacts(params: ContactsParams, signal?: AbortSignal): Promise<ContactsResponse> {
  const body = await apiGet<unknown>('/contacts', {
    params: { q: params.q || undefined, page: params.page, limit: CONTACTS_PAGE_SIZE },
    signal,
  })
  return parseResponse(contactsResponseSchema, body)
}
