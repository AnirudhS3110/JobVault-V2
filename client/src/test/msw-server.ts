import { setupServer } from 'msw/node'
import { aiKeyUnavailable } from '@/test/ai-key-handlers'

// Handlers are added per test with server.use(...); responses are copied from docs/API.md. The one default is the AI
// key, an extra on several pages: off unless a test turns it on.
export const server = setupServer(aiKeyUnavailable)
