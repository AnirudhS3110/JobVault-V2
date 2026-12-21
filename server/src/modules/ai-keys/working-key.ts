import { createSecretBox } from '../../utils/secret-box.js';
import { AiKey, type IAiKey } from './ai-key.model.js';

export type WorkingKeyCheck = (userId: string) => Promise<boolean>;

/**
 * Whether a user has a key that exists, is ACTIVE and can be decrypted on this server. The API asks
 * before it starts work that needs the key. Without an encryption secret nobody has one.
 */
export function createWorkingKeyCheck(encryptionSecret: string | null): WorkingKeyCheck {
  const box = encryptionSecret === null ? null : createSecretBox(encryptionSecret);

  return async (userId) => {
    if (!box) {
      return false;
    }
    const key = await AiKey.findOne({ userId, status: 'ACTIVE' }).lean<IAiKey>();
    if (!key) {
      return false;
    }
    try {
      box.open(key, userId);
      return true;
    } catch {
      return false;
    }
  };
}
