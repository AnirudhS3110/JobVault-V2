import { AiKey, type AiKeyStatus } from '../modules/ai-keys/ai-key.model.js';
import { User } from '../modules/auth/user.model.js';
import { createSecretBox } from '../utils/secret-box.js';

/** The encryption secret of test apps, and a made-up key. */
export const TEST_ENCRYPTION_SECRET = 'a1'.repeat(32);
const TEST_KEY = 'fake-gemini-key-for-tests';

/** Gives a user a saved key without asking Google. */
export async function saveTestKey(userId: string, status: AiKeyStatus = 'ACTIVE'): Promise<void> {
  const sealed = createSecretBox(TEST_ENCRYPTION_SECRET).seal(TEST_KEY, userId);
  await AiKey.updateOne(
    { userId },
    { $set: { ...sealed, lastFour: TEST_KEY.slice(-4), status, savedAt: new Date() } },
    { upsert: true },
  );
}

/** The same for a signed-in test user, found by email. */
export async function saveTestKeyFor(email: string, status?: AiKeyStatus): Promise<void> {
  const user = await User.findOne({ email }).lean();
  if (!user) {
    throw new Error('Test user is missing');
  }
  await saveTestKey(user._id.toString(), status);
}
