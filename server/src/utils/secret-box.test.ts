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
