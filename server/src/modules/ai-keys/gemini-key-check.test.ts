import { ApiError } from '@google/genai';
import { describe, expect, it } from 'vitest';
import { checkResultOf } from './gemini-key-check.js';

const apiError = (status: number, message: string) => new ApiError({ status, message: JSON.stringify({ error: { message } }) });

describe('checkResultOf', () => {
  it.each([
    [400, 'API key not valid. Please pass a valid API key.'],
    [401, 'unauthenticated'],
    [403, 'permission denied'],
  ])('reads a %s refusal as a rejected key', (status, message) => {
    expect(checkResultOf(apiError(status, message))).toBe('REJECTED');
  });

  it.each([
    [400, 'Invalid JSON payload'],
    [429, 'quota'],
    [503, 'overloaded'],
  ])('does not blame the key for a %s (%s)', (status, message) => {
    expect(checkResultOf(apiError(status, message))).toBe('UNAVAILABLE');
  });

  it('does not blame the key for a network failure', () => {
    expect(checkResultOf(new Error('ECONNRESET'))).toBe('UNAVAILABLE');
  });
});
