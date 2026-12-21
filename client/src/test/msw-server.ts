import { setupServer } from 'msw/node'
import { aiKeyUnavailable } from '@/test/ai-key-handlers'
import { jobPreferencesNone } from '@/test/job-preferences-handlers'

// Handlers are added per test with server.use(...); responses are copied from docs/API.md. The defaults are the AI
// key (off unless a test turns it on) and job preferences (nothing saved yet).
export const server = setupServer(aiKeyUnavailable, jobPreferencesNone)
