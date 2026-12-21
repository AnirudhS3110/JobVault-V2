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
 * Finds the reader a user has unlocked: an extractor for their own key, or null when they have no
 * usable key. It never throws. Every call builds a new extractor: an extractor remembers refusals,
 * and one user's bad key or used-up quota must not affect others.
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
        async extract(content) {
          const answer = await extractor.extract(content);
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
