/** What a transport reports when the API (or the network) fails. Never carries the key or URL. */
export class GeminiApiError extends Error {
  constructor(
    /** HTTP status; 0 for network errors and timeouts. */
    public readonly status: number,
    message: string,
    public readonly options: { retryAfterMs?: number; projectWide?: boolean; invalidKey?: boolean; timedOut?: boolean } = {},
  ) {
    super(message);
    this.name = 'GeminiApiError';
  }
}

export interface GeminiFile {
  mimeType: string;
  data: Buffer;
}

export interface GeminiRequest {
  model: string;
  prompt: string;
  signal: AbortSignal;
  jsonSchema: unknown;
  maxOutputTokens: number;
  file?: GeminiFile;
}

/** Sends one request and returns the model's raw text. Implemented over the SDK, or faked. */
export interface GeminiTransport {
  generate(request: GeminiRequest): Promise<string>;
}

export type ErrorKind = 'AUTH' | 'RATE_LIMIT' | 'TEMPORARY' | 'TIMEOUT' | 'MODEL_NOT_FOUND' | 'BAD_REQUEST';

/** Safe to log: no key, no prompt, no file, no model output. */
export type GeminiEvent =
  | { type: 'auth_failed' }
  | { type: 'breaker_open' }
  | { type: 'rate_limited'; model: string }
  | { type: 'model_failed'; model: string; kind: ErrorKind | 'INVALID_OUTPUT' }
  | { type: 'stopped'; reason: 'budget' | 'calls' | 'rate_limit' };
