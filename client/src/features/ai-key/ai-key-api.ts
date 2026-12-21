import { z } from 'zod'
import { apiDelete, apiGet, apiPost } from '@/services/api-client'
import { parseResponse } from '@/services/parse-response'

export const aiKeyKeys = { all: ['ai-key'] as const }

/** `data` of `GET` and `POST /api/ai-key` (docs/API.md "AI key"). The key itself is never sent back. */
const aiKeyStateSchema = z.object({
  /** False when this server cannot store keys: the feature is then not shown. */
  available: z.boolean(),
  key: z
    .object({
      lastFour: z.string(),
      /** `REJECTED`: Google refused it after it was saved. */
      status: z.enum(['ACTIVE', 'REJECTED']),
      savedAt: z.string(),
    })
    .nullable(),
})

export type AiKeyState = z.infer<typeof aiKeyStateSchema>
export type SavedAiKey = NonNullable<AiKeyState['key']>

export async function fetchAiKey(signal?: AbortSignal): Promise<AiKeyState> {
  return parseResponse(aiKeyStateSchema, await apiGet<unknown>('/ai-key', { signal }))
}

export async function saveAiKey(apiKey: string): Promise<AiKeyState> {
  return parseResponse(aiKeyStateSchema, await apiPost<unknown>('/ai-key', { apiKey }))
}

export async function deleteAiKey(): Promise<void> {
  await apiDelete<unknown>('/ai-key')
}
