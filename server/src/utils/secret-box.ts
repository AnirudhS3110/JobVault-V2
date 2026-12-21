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

/** An encrypted binary value. Every part is a Buffer and useless without the secret. */
export interface SealedBytes {
  ciphertext: Buffer;
  iv: Buffer;
  authTag: Buffer;
}

export interface SecretBox {
  /** `context` (for example the owner's id) is not secret, but the same one is needed to open the value. */
  seal(plaintext: string, context: string): SealedSecret;
  /** Throws when the value was changed, or the secret or the context is not the one used to seal it. */
  open(sealed: SealedSecret, context: string): string;
  sealBytes(data: Buffer, context: string): SealedBytes;
  /** Throws when the value was changed, or the secret or the context is not the one used to seal it. */
  openBytes(sealed: SealedBytes, context: string): Buffer;
}

function sealBuffer(key: Buffer, data: Buffer, context: string): SealedBytes {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv, { authTagLength: TAG_BYTES });
  cipher.setAAD(Buffer.from(context, 'utf8'));
  const ciphertext = Buffer.concat([cipher.update(data), cipher.final()]);
  return { ciphertext, iv, authTag: cipher.getAuthTag() };
}

function openBuffer(key: Buffer, sealed: SealedBytes, context: string): Buffer {
  const decipher = createDecipheriv(ALGORITHM, key, sealed.iv, { authTagLength: TAG_BYTES });
  decipher.setAAD(Buffer.from(context, 'utf8'));
  decipher.setAuthTag(sealed.authTag);
  return Buffer.concat([decipher.update(sealed.ciphertext), decipher.final()]);
}

/** Encrypts small secrets for storage with AES-256-GCM. `secretHex` is 32 bytes as 64 hex characters. */
export function createSecretBox(secretHex: string): SecretBox {
  const key = Buffer.from(secretHex, 'hex');
  if (key.length !== 32) {
    throw new Error('The encryption secret must be 64 hexadecimal characters');
  }

  return {
    seal(plaintext, context) {
      const sealed = sealBuffer(key, Buffer.from(plaintext, 'utf8'), context);
      return {
        ciphertext: sealed.ciphertext.toString('base64'),
        iv: sealed.iv.toString('base64'),
        authTag: sealed.authTag.toString('base64'),
      };
    },
    open(sealed, context) {
      const opened = openBuffer(
        key,
        {
          ciphertext: Buffer.from(sealed.ciphertext, 'base64'),
          iv: Buffer.from(sealed.iv, 'base64'),
          authTag: Buffer.from(sealed.authTag, 'base64'),
        },
        context,
      );
      return opened.toString('utf8');
    },
    sealBytes(data, context) {
      return sealBuffer(key, data, context);
    },
    openBytes(sealed, context) {
      return openBuffer(key, sealed, context);
    },
  };
}
