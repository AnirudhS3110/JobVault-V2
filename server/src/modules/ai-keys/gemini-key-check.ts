import { GoogleGenAI } from '@google/genai';
import { toApiError } from '../extraction/gemini.transport.js';
import type { KeyCheck } from './ai-keys.service.js';

const CHECK_TIMEOUT_MS = 10_000;

/** What a failed check says about the key. Only a clear refusal counts against it. */
export function checkResultOf(error: unknown): KeyCheck {
  const { status, options } = toApiError(error);
  const refused = status === 401 || status === 403 || (status === 400 && options.invalidKey === true);
  return refused ? 'REJECTED' : 'UNAVAILABLE';
}

/** Lists one model: it needs a valid key but generates nothing. The error is reduced, never logged. */
export async function checkGeminiKey(apiKey: string): Promise<KeyCheck> {
  try {
    const client = new GoogleGenAI({ apiKey });
    await client.models.list({ config: { pageSize: 1, abortSignal: AbortSignal.timeout(CHECK_TIMEOUT_MS) } });
    return 'VALID';
  } catch (error) {
    return checkResultOf(error);
  }
}
