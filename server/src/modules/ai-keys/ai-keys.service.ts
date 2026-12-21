import { AppError } from '../../utils/app-error.js';
import { createSecretBox } from '../../utils/secret-box.js';
import { AiKey, type AiKeyStatus, type IAiKey } from './ai-key.model.js';

export type KeyCheck = 'VALID' | 'REJECTED' | 'UNAVAILABLE';
/** Asks Google whether it accepts a key. Never throws. */
export type KeyChecker = (apiKey: string) => Promise<KeyCheck>;

export interface AiKeysOptions {
  /** `null` when AI_KEY_ENCRYPTION_SECRET is not set: keys cannot be saved, everything else works. */
  encryptionSecret: string | null;
  checkKey: KeyChecker;
}

export interface AiKeyView {
  lastFour: string;
  status: AiKeyStatus;
  savedAt: Date;
}

export interface AiKeyState {
  /** Whether this server can store keys at all. */
  available: boolean;
  key: AiKeyView | null;
}

function toView(key: IAiKey): AiKeyView {
  return { lastFour: key.lastFour, status: key.status, savedAt: key.savedAt };
}

export function createAiKeysService({ encryptionSecret, checkKey }: AiKeysOptions) {
  const box = encryptionSecret === null ? null : createSecretBox(encryptionSecret);

  async function getAiKey(userId: string): Promise<AiKeyState> {
    if (!box) {
      return { available: false, key: null };
    }
    const key = await AiKey.findOne({ userId }).lean<IAiKey>();
    return { available: true, key: key ? toView(key) : null };
  }

  /** Saves the key, or replaces the saved one, once Google has accepted it. */
  async function saveAiKey(userId: string, apiKey: string): Promise<AiKeyState> {
    if (!box) {
      throw new AppError(503, 'AI_KEYS_UNAVAILABLE', 'Saving an API key is not available on this server.');
    }
    const check = await checkKey(apiKey);
    if (check === 'REJECTED') {
      throw new AppError(422, 'AI_KEY_REJECTED', 'Google did not accept this API key. Check that you copied all of it.');
    }
    if (check === 'UNAVAILABLE') {
      throw new AppError(503, 'AI_KEY_CHECK_FAILED', 'The key could not be checked with Google. Try again in a moment.');
    }

    const key = await AiKey.findOneAndUpdate(
      { userId },
      { $set: { ...box.seal(apiKey, userId), lastFour: apiKey.slice(-4), status: 'ACTIVE', savedAt: new Date() } },
      { upsert: true, returnDocument: 'after', runValidators: true },
    ).lean<IAiKey>();
    return { available: true, key: key ? toView(key) : null };
  }

  /** Works without the encryption secret too, so a user can always remove their key. */
  async function deleteAiKey(userId: string): Promise<void> {
    await AiKey.deleteOne({ userId });
  }

  return { getAiKey, saveAiKey, deleteAiKey };
}

export type AiKeysService = ReturnType<typeof createAiKeysService>;
