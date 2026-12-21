import type { Types } from 'mongoose';
import { createSecretBox } from '../../utils/secret-box.js';
import type { GeminiExtractor } from '../extraction/gemini.client.js';
import { AiKey, type IAiKey } from './ai-key.model.js';

/*
 * Runs in the worker process. It reads AiKey and may only change `status`; saving and removing
 * keys belongs to the API (ai-keys.service.ts).
 */

export type AiResolverEvent = 'key_unreadable' | 'key_rejected' | 'status_not_saved';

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
  const box = createSecretBox(options.encryptionSecret);
  const emit = options.onEvent ?? (() => undefined);

  /** Matching the ciphertext leaves a key that was replaced in the meantime alone. */
  async function markRejected(key: IAiKey & { _id: Types.ObjectId }): Promise<void> {
    emit('key_rejected');
    try {
      await AiKey.updateOne({ _id: key._id, ciphertext: key.ciphertext }, { $set: { status: 'REJECTED' } });
    } catch {
      emit('status_not_saved');
    }
  }

  return async (userId) => {
    try {
      const key = await AiKey.findOne({ userId, status: 'ACTIVE' }).lean<IAiKey & { _id: Types.ObjectId }>();
      if (!key) {
        return null;
      }
      let refused = false;
      const extractor = options.createExtractor(box.open(key, userId), () => {
        refused = true;
      });
      return {
        async extract(pageText) {
          const answer = await extractor.extract(pageText);
          if (refused) {
            await markRejected(key);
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
