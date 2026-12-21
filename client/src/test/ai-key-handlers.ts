import { http, HttpResponse } from 'msw'
import type { AiKeyState, SavedAiKey } from '@/features/ai-key/ai-key-api'

// Bodies follow docs/API.md "AI key".

/** The server cannot store keys, so the feature is not shown. The default for every test that is not about it. */
export const aiKeyUnavailable = http.get('*/api/ai-key', () => HttpResponse.json({ success: true, data: { available: false, key: null } }))

export function makeAiKey(overrides: Partial<SavedAiKey> = {}): SavedAiKey {
  return { lastFour: '1a2b', status: 'ACTIVE', savedAt: '2026-12-15T10:00:00.000Z', ...overrides }
}

/** A small in-memory `/api/ai-key`. Keys that contain "refused" are not accepted, as if Google said no. */
export function fakeAiKeyServer(initial: SavedAiKey | null = null) {
  const state: AiKeyState = { available: true, key: initial }
  const saved: string[] = []
  const answer = () => HttpResponse.json({ success: true, data: state })
  const handlers = [
    http.get('*/api/ai-key', answer),
    http.post('*/api/ai-key', async ({ request }) => {
      const { apiKey } = (await request.json()) as { apiKey: string }
      if (apiKey.includes('refused')) {
        return HttpResponse.json(
          { success: false, error: { code: 'AI_KEY_REJECTED', message: 'Google did not accept this API key. Check that you copied all of it.' } },
          { status: 422 },
        )
      }
      saved.push(apiKey)
      state.key = makeAiKey({ lastFour: apiKey.slice(-4), savedAt: '2026-12-20T10:00:00.000Z' })
      return answer()
    }),
    http.delete('*/api/ai-key', () => {
      state.key = null
      return HttpResponse.json({ success: true, data: { deleted: true } })
    }),
  ]
  return { handlers, saved, state }
}
