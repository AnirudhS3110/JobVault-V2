import { QueryClient } from '@tanstack/react-query'
import { describe, expect, it } from 'vitest'
import { authKeys } from '@/features/auth/auth-api'
import { endSession } from '@/features/auth/session'
import { testUser } from '@/test/auth-handlers'

describe('endSession', () => {
  it('records "signed out" for the session query', () => {
    const client = new QueryClient()
    client.setQueryData(authKeys.me, testUser)

    endSession(client)

    expect(client.getQueryData(authKeys.me)).toBeNull()
  })

  it('removes the cached data of every other query', () => {
    const client = new QueryClient()
    client.setQueryData(authKeys.me, testUser)
    client.setQueryData(['jobs', 'mine', {}], { items: [1] })
    client.setQueryData(['applications', 'list', {}], { items: [2] })
    client.setQueryData(['contacts'], { companies: [] })

    endSession(client)

    expect(client.getQueryData(['jobs', 'mine', {}])).toBeUndefined()
    expect(client.getQueryData(['applications', 'list', {}])).toBeUndefined()
    expect(client.getQueryData(['contacts'])).toBeUndefined()
    expect(client.getQueryCache().getAll().map((query) => query.queryKey)).toEqual([authKeys.me])
  })

  it('cancels a request that is still running so its answer cannot refill the cache', async () => {
    const client = new QueryClient()
    let release: (value: string) => void = () => undefined
    const pending = client.fetchQuery({
      queryKey: ['jobs', 'explore'],
      queryFn: () => new Promise<string>((resolve) => (release = resolve)),
    })
    const outcome = pending.then(() => 'resolved', () => 'cancelled')

    endSession(client)
    release('late answer')

    expect(await outcome).toBe('cancelled')
    expect(client.getQueryData(['jobs', 'explore'])).toBeUndefined()
  })
})
