import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import type { ReactNode } from 'react'
import { beforeEach, expect, it, vi } from 'vitest'
import { authKeys } from '@/features/auth/auth-api'
import { useLogout } from '@/features/auth/use-logout'
import { leaveTo } from '@/lib/leave-to'
import { server } from '@/test/msw-server'

vi.mock('@/lib/env', () => ({ env: { apiBaseUrl: '/api', websiteUrl: 'https://website.example' } }))
vi.mock('@/lib/leave-to', () => ({ leaveTo: vi.fn() }))

beforeEach(() => vi.mocked(leaveTo).mockClear())

function setUp() {
  const queryClient = new QueryClient()
  queryClient.setQueryData(authKeys.me, { id: 'u1' })
  queryClient.setQueryData(['jobs', 'mine'], { items: ['private job'] })
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  )
  return { queryClient, ...renderHook(() => useLogout(), { wrapper }) }
}

it('goes to the website after signing out, and clears the private data when the page is left', async () => {
  server.use(http.post('*/api/auth/logout', () => HttpResponse.json({ success: true, data: { loggedOut: true } })))
  const { queryClient, result } = setUp()

  result.current.mutate()

  await waitFor(() => expect(leaveTo).toHaveBeenCalledExactlyOnceWith('https://website.example'))
  window.dispatchEvent(new Event('pagehide'))
  expect(queryClient.getQueryData(['jobs', 'mine'])).toBeUndefined()
  expect(queryClient.getQueryData(authKeys.me)).toBeNull()
})

it('stays in the app when signing out fails', async () => {
  server.use(http.post('*/api/auth/logout', () => HttpResponse.json({ success: false, error: { code: 'INTERNAL_SERVER_ERROR', message: 'x' } }, { status: 500 })))
  const { queryClient, result } = setUp()

  result.current.mutate()

  await waitFor(() => expect(result.current.isError).toBe(true))
  expect(leaveTo).not.toHaveBeenCalled()
  expect(queryClient.getQueryData(authKeys.me)).toEqual({ id: 'u1' })
})
