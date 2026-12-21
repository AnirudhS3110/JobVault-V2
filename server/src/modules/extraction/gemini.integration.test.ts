import 'dotenv/config';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { answerSchema, buildPrompt, EXTRACTION_MAX_OUTPUT_TOKENS, GeminiApiError } from './gemini.client.js';
import { loadGeminiModels } from '../ai/gemini.config.js';
import { createGeminiTransport } from '../ai/gemini.transport.js';

// Real Gemini API, only when GEMINI_API_KEY and GEMINI_MODEL_PRIMARY are configured. It sends one
// tiny made-up sentence per model and reports pass/fail plus the HTTP status. It never prints the
// key, the prompt or the response. A failure here can mean a wrong model name, a key problem or an
// exhausted quota in your own Google AI Studio project: check the status code.
// GEMINI_API_KEY is only for this test: the application never reads it.
const apiKey = process.env.GEMINI_API_KEY?.trim() ?? '';
const models = apiKey === '' ? [] : loadGeminiModels(process.env);

describe.skipIf(models.length === 0)('Gemini connectivity', () => {
  it.each(models)('model %s answers with output that matches the schema', async (model) => {
    const transport = createGeminiTransport(apiKey);
    const page = 'Backend Engineer at Acme Corp. Location: Chennai, India. Full-time.';

    const raw = await transport
      .generate({
        model,
        prompt: buildPrompt(page),
        signal: AbortSignal.timeout(30_000),
        jsonSchema: z.toJSONSchema(answerSchema),
        maxOutputTokens: EXTRACTION_MAX_OUTPUT_TOKENS,
      })
      .catch((error: unknown) => {
        const status = error instanceof GeminiApiError ? error.status : 'unknown';
        throw new Error(`Gemini model "${model}" failed with status ${String(status)}`);
      });

    const parsed = answerSchema.safeParse(JSON.parse(raw));
    expect(parsed.success, `model "${model}" returned output that does not match the schema`).toBe(true);
  });
});

describe.skipIf(models.length > 0)('Gemini connectivity (skipped)', () => {
  it.skip('GEMINI_API_KEY / GEMINI_MODEL_PRIMARY are not configured', () => undefined);
});
