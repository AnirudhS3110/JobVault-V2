import { setupServer } from 'msw/node'
import { aiKeyUnavailable } from '@/test/ai-key-handlers'
import { jobPreferencesNone } from '@/test/job-preferences-handlers'
import { matchesUnavailable } from '@/test/matches-handlers'
import { resumeUnavailable } from '@/test/resume-handlers'

// Handlers are added per test with server.use(...); responses are copied from docs/API.md. The defaults are the AI
// key (off unless a test turns it on), job preferences (nothing saved yet), the resume feature (off unless a test
// turns it on) and matching (off unless a test turns it on).
export const server = setupServer(aiKeyUnavailable, jobPreferencesNone, matchesUnavailable, resumeUnavailable)
