import type { Types } from 'mongoose';
import { createSecretBox } from '../../utils/secret-box.js';
import { AiKey, type IAiKey } from './ai-key.model.js';

/*
 * Runs in the worker process. It reads AiKey and may only change `status`; saving and removing
 * keys belongs to the API (ai-keys.service.ts).
 */

export type UserKeyEvent = 'key_unreadable' | 'key_rejected' | 'status_not_saved';

export interface UserKeyReaderOptions {
  encryptionSecret: string;
  /** Safe to log: no key and no error text. */
  onEvent?: (event: UserKeyEvent) => void;
}

export interface UserKeyAccess {
  apiKey: string;
  /** Marks this key REJECTED unless it was replaced in the meantime. Never throws. */
  markRejected(): Promise<void>;
}

export type UserKeyReader = (userId: string) => Promise<UserKeyAccess | null>;

/**
 * Finds the active Gemini key of a user and decrypts it, or null. It never throws: the caller
 * decides what a missing key means, and a broken one must not stop the worker.
 */
export function createUserKeyReader(options: UserKeyReaderOptions): UserKeyReader {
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
      return {
        apiKey: box.open(key, userId),
        markRejected: () => markRejected(key),
      };
    } catch {
      emit('key_unreadable');
      return null;
    }
  };
}
