import { describe, expect, it } from 'vitest';
import { createSecretBox } from './secret-box.js';

const SECRET = 'a1'.repeat(32);
const VALUE = 'fake-gemini-key-1234567890';

describe('createSecretBox', () => {
  const box = createSecretBox(SECRET);

  it('opens what it sealed, and the sealed form does not contain the value', () => {
    const sealed = box.seal(VALUE, 'user-1');

    expect(box.open(sealed, 'user-1')).toBe(VALUE);
    expect(JSON.stringify(sealed)).not.toContain(VALUE);
    expect(Buffer.from(sealed.ciphertext, 'base64').toString('utf8')).not.toContain(VALUE);
  });

  it('never produces the same result twice', () => {
    expect(box.seal(VALUE, 'user-1')).not.toEqual(box.seal(VALUE, 'user-1'));
  });

  it('refuses another context, another secret and a changed value', () => {
    const sealed = box.seal(VALUE, 'user-1');
    const bytes = Buffer.from(sealed.ciphertext, 'base64');
    bytes[0] = (bytes[0] ?? 0) ^ 1;

    expect(() => box.open(sealed, 'user-2')).toThrow();
    expect(() => createSecretBox('b2'.repeat(32)).open(sealed, 'user-1')).toThrow();
    expect(() => box.open({ ...sealed, ciphertext: bytes.toString('base64') }, 'user-1')).toThrow();
  });

  it.each(['', 'short', 'zz'.repeat(32), 'a1'.repeat(16)])('refuses the secret "%s"', (secret) => {
    expect(() => createSecretBox(secret)).toThrow(/64 hexadecimal/);
  });
});

describe('secret box binary values', () => {
  const box = createSecretBox(SECRET);
  const DATA = Buffer.from('%PDF-1.7\nprivate resume bytes \x00\x01\xff\xfe\n%%EOF\n', 'latin1');

  it('round-trips bytes with Buffer parts and hides the plaintext', () => {
    const sealed = box.sealBytes(DATA, 'resume:user-1');

    expect(Buffer.isBuffer(sealed.ciphertext)).toBe(true);
    expect(Buffer.isBuffer(sealed.iv)).toBe(true);
    expect(Buffer.isBuffer(sealed.authTag)).toBe(true);
    expect(box.openBytes(sealed, 'resume:user-1').equals(DATA)).toBe(true);
    expect(sealed.ciphertext.includes(Buffer.from('private resume'))).toBe(false);
    expect(box.sealBytes(DATA, 'resume:user-1').ciphertext.equals(sealed.ciphertext)).toBe(false);
  });

  it('refuses another secret, another context and changed data', () => {
    const sealed = box.sealBytes(DATA, 'resume:user-1');
    const changed = Buffer.from(sealed.ciphertext);
    changed[0] = (changed[0] ?? 0) ^ 1;
    const changedTag = Buffer.from(sealed.authTag);
    changedTag[0] = (changedTag[0] ?? 0) ^ 1;

    expect(() => createSecretBox('b2'.repeat(32)).openBytes(sealed, 'resume:user-1')).toThrow();
    expect(() => box.openBytes(sealed, 'resume:user-2')).toThrow();
    expect(() => box.openBytes({ ...sealed, ciphertext: changed }, 'resume:user-1')).toThrow();
    expect(() => box.openBytes({ ...sealed, authTag: changedTag }, 'resume:user-1')).toThrow();
  });

  it('keeps sealed strings and sealed bytes in separate contexts', () => {
    const stringSealed = box.seal('secret', 'user-1');
    const byteSealed = box.sealBytes(Buffer.from('secret'), 'user-1');

    expect(() => box.open(stringSealed, 'user-1')).not.toThrow();
    expect(() => box.openBytes(byteSealed, 'user-1')).not.toThrow();
    expect(() => box.openBytes({ ...byteSealed, ciphertext: Buffer.from(stringSealed.ciphertext, 'base64') }, 'user-1')).toThrow();
  });
});
