import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'
import { fetchContacts } from '@/features/contacts/contacts-api'
import { fakeContactsServer, makeContactCompany } from '@/test/contacts-handlers'
import { server } from '@/test/msw-server'

describe('fetchContacts', () => {
  it('asks for a page with q and the page size, and parses the answer', async () => {
    const fake = fakeContactsServer([makeContactCompany()])
    server.use(...fake.handlers)

    const answer = await fetchContacts({ q: 'acme', page: 2 })

    expect(fake.requests[0]?.searchParams.get('q')).toBe('acme')
    expect(fake.requests[0]?.searchParams.get('page')).toBe('2')
    expect(fake.requests[0]?.searchParams.get('limit')).toBe('20')
    expect(answer).toEqual({
      companies: [],
      pagination: { page: 2, limit: 20, total: 1, totalPages: 1 },
    })
  })

  it('leaves out an empty search', async () => {
    const fake = fakeContactsServer([makeContactCompany()])
    server.use(...fake.handlers)
    await fetchContacts({ q: '', page: 1 })
    expect(fake.requests[0]?.searchParams.has('q')).toBe(false)
  })

  it('refuses an answer of the wrong shape', async () => {
    server.use(http.get('*/api/contacts', () => HttpResponse.json({ success: true, data: { companies: [{ company: 1 }], pagination: {} } })))
    await expect(fetchContacts({ q: '', page: 1 })).rejects.toThrow(/unexpected/i)
  })
})
