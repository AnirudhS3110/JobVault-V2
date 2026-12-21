import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const TAG_BYTES = 16;

/** An encrypted value. Every part is base64 and useless without the secret. */
export interface SealedSecret {
  ciphertext: string;
  iv: string;
  authTag: string;
}

export interface SecretBox {
  /** `context` (for example the owner's id) is not secret, but the same one is needed to open the value. */
  seal(plaintext: string, context: string): SealedSecret;
  /** Throws when the value was changed, or the secret or the context is not the one used to seal it. */
  open(sealed: SealedSecret, context: string): string;
}

/** Encrypts small secrets for storage with AES-256-GCM. `secretHex` is 32 bytes as 64 hex characters. */
export function createSecretBox(secretHex: string): SecretBox {
  const key = Buffer.from(secretHex, 'hex');
  if (key.length !== 32) {
    throw new Error('The encryption secret must be 64 hexadecimal characters');
  }

  return {
    seal(plaintext, context) {
      const iv = randomBytes(IV_BYTES);
      const cipher = createCipheriv(ALGORITHM, key, iv, { authTagLength: TAG_BYTES });
      cipher.setAAD(Buffer.from(context, 'utf8'));
      const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
      return {
        ciphertext: ciphertext.toString('base64'),
        iv: iv.toString('base64'),
        authTag: cipher.getAuthTag().toString('base64'),
      };
    },
    open(sealed, context) {
      const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(sealed.iv, 'base64'), { authTagLength: TAG_BYTES });
      decipher.setAAD(Buffer.from(context, 'utf8'));
      decipher.setAuthTag(Buffer.from(sealed.authTag, 'base64'));
      return Buffer.concat([decipher.update(Buffer.from(sealed.ciphertext, 'base64')), decipher.final()]).toString('utf8');
    },
  };
}
