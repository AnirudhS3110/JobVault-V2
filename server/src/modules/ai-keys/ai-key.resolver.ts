import type { GeminiExtractor } from '../extraction/gemini.client.js';
import { createUserKeyReader, type UserKeyEvent } from './user-key.reader.js';

/*
 * Runs in the worker process. It reads AiKey and may only change `status`; saving and removing
 * keys belongs to the API (ai-keys.service.ts).
 */

export type AiResolverEvent = UserKeyEvent;

export interface AiResolverOptions {
  encryptionSecret: string;
  /** Builds an extractor for one key. It must call `onAuthFailed` when Google refuses the key. */
  createExtractor: (apiKey: string, onAuthFailed: () => void) => GeminiExtractor;
  /** Safe to log: no key and no error text. */
  onEvent?: (event: AiResolverEvent) => void;
}

/**
 * Finds the AI help a user has unlocked: an extractor for their own key, or null. It never throws,
 * because a missing or broken key must not fail an extraction. Every call builds a new extractor:
 * an extractor remembers refusals, and one user's bad key or used-up quota must not affect others.
 */
export function createAiResolver(options: AiResolverOptions): (userId: string) => Promise<GeminiExtractor | null> {
  const readUserKey = createUserKeyReader({
    encryptionSecret: options.encryptionSecret,
    onEvent: options.onEvent,
  });
  const emit = options.onEvent ?? (() => undefined);

  return async (userId) => {
    const access = await readUserKey(userId);
    if (!access) {
      return null;
    }
    try {
      let refused = false;
      const extractor = options.createExtractor(access.apiKey, () => {
        refused = true;
      });
      return {
        async extract(pageText) {
          const answer = await extractor.extract(pageText);
          if (refused) {
            await access.markRejected();
          }
          return answer;
        },
      };
    } catch {
      emit('key_unreadable');
      return null;
    }
  };
}
