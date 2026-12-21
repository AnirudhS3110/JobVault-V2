import { ApiError } from '@google/genai';
import type * as GenAi from '@google/genai';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GeminiApiError } from './gemini.types.js';
import { createGeminiTransport, toApiError } from './gemini.transport.js';

const { generateContent } = vi.hoisted(() => ({ generateContent: vi.fn() }));

vi.mock('@google/genai', async (importOriginal) => {
  const actual = await importOriginal<typeof GenAi>();
  class FakeGoogleGenAI {
    readonly models = { generateContent };
  }
  return { ...actual, GoogleGenAI: FakeGoogleGenAI };
});

function apiError(status: number, body: unknown): ApiError {
  return new ApiError({ status, message: typeof body === 'string' ? body : JSON.stringify(body) });
}

describe('toApiError', () => {
  it('reads the retry delay from a 429 body', () => {
    const error = toApiError(
      apiError(429, { error: { code: 429, message: 'quota', details: [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '7s' }] } }),
    );

    expect(error).toBeInstanceOf(GeminiApiError);
    expect(error.status).toBe(429);
    expect(error.options.retryAfterMs).toBe(7000);
    expect(error.options.projectWide).toBe(false);
  });

  it('flags per-project and per-day quotas as project-wide', () => {
    const error = toApiError(
      apiError(429, {
        error: { details: [{ violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel', quotaMetric: 'x' }] }] },
      }),
    );

    expect(error.options.projectWide).toBe(true);
  });

  it('recognizes an invalid API key on a 400', () => {
    const error = toApiError(apiError(400, { error: { code: 400, message: 'API key not valid. Please pass a valid API key.' } }));

    expect(error.options.invalidKey).toBe(true);
  });

  it('does not treat other 400s as a key problem', () => {
    expect(toApiError(apiError(400, { error: { message: 'Invalid JSON payload' } })).options.invalidKey).toBe(false);
  });

  it('drops the original message, which could echo request details', () => {
    const error = toApiError(apiError(500, 'internal: key=SECRET-VALUE-123 request body ...'));

    expect(error.message).not.toContain('SECRET-VALUE-123');
    expect(error.status).toBe(500);
  });

  it('maps anything that is not an API error to a network-style failure', () => {
    const error = toApiError(new Error('ECONNRESET'));

    expect(error.status).toBe(0);
    expect(error.message).not.toContain('ECONNRESET');
  });
});

describe('createGeminiTransport', () => {
  beforeEach(() => {
    generateContent.mockReset();
  });

  it('sends the given jsonSchema, output limit and prompt', async () => {
    generateContent.mockResolvedValue({ text: '{"answer":"ok"}' });
    const transport = createGeminiTransport('secret-key');
    const signal = new AbortController().signal;
    const jsonSchema = { type: 'object', properties: { answer: { type: 'string' } } };

    const raw = await transport.generate({ model: 'model-x', prompt: 'Say hello', signal, jsonSchema, maxOutputTokens: 256 });

    expect(raw).toBe('{"answer":"ok"}');
    expect(generateContent).toHaveBeenCalledWith({
      model: 'model-x',
      contents: 'Say hello',
      config: {
        responseMimeType: 'application/json',
        responseJsonSchema: jsonSchema,
        temperature: 0,
        maxOutputTokens: 256,
        abortSignal: signal,
      },
    });
  });

  it('sends a file inline as base64 with its MIME type and the prompt', async () => {
    generateContent.mockResolvedValue({ text: '{"answer":"ok"}' });
    const transport = createGeminiTransport('secret-key');
    const signal = new AbortController().signal;
    const jsonSchema = { type: 'object' };
    const file = { mimeType: 'application/pdf', data: Buffer.from('%PDF-1.7 resume') };

    await transport.generate({ model: 'model-x', prompt: 'Read this', signal, jsonSchema, maxOutputTokens: 512, file });

    expect(generateContent).toHaveBeenCalledWith({
      model: 'model-x',
      contents: [
        { inlineData: { mimeType: 'application/pdf', data: file.data.toString('base64') } },
        { text: 'Read this' },
      ],
      config: {
        responseMimeType: 'application/json',
        responseJsonSchema: jsonSchema,
        temperature: 0,
        maxOutputTokens: 512,
        abortSignal: signal,
      },
    });
  });
});
