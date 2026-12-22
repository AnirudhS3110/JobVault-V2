import '@testing-library/jest-dom/vitest'
import { cleanup, configure } from '@testing-library/react'
import { afterAll, afterEach, beforeAll } from 'vitest'
import { installBrowserStubs, resetBrowserStubs } from '@/test/browser-stubs'
import { server } from '@/test/msw-server'

installBrowserStubs()

// The first page a test file renders can take over the default second when every core is busy.
configure({ asyncUtilTimeout: 3000 })

// 'error' makes any request without a handler fail the test instead of reaching a real network.
beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' })
})

afterEach(() => {
  cleanup()
  server.resetHandlers()
  resetBrowserStubs()
})

afterAll(() => {
  server.close()
})
