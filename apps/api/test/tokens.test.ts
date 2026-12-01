import { describe, expect, it } from 'vitest';
import { decryptToken, encryptToken, TokenKeyError } from '../src/crypto/tokens.js';

const key = Buffer.alloc(32, 7).toString('base64');
const otherKey = Buffer.alloc(32, 9).toString('base64');

describe('token encryption', () => {
  it('round-trips and uses iv:tag:ct base64 format', () => {
    const enc = encryptToken('EAAB-secret-token', key);
    const parts = enc.split(':');
    expect(parts).toHaveLength(3);
    expect(Buffer.from(parts[0] as string, 'base64')).toHaveLength(12);
    expect(Buffer.from(parts[1] as string, 'base64')).toHaveLength(16);
    expect(enc).not.toContain('EAAB-secret-token');
    expect(decryptToken(enc, key)).toBe('EAAB-secret-token');
  });

  it('produces different ciphertext each time', () => {
    expect(encryptToken('same', key)).not.toBe(encryptToken('same', key));
  });

  it('throws TokenKeyError for a wrong key', () => {
    expect(() => decryptToken(encryptToken('x', key), otherKey)).toThrow(TokenKeyError);
  });

  it('throws TokenKeyError for tampered or malformed input', () => {
    const [iv, tag, ct] = encryptToken('hello world', key).split(':') as [string, string, string];
    const buf = Buffer.from(ct, 'base64');
    buf[0] = (buf[0] ?? 0) ^ 1;
    expect(() => decryptToken(`${iv}:${tag}:${buf.toString('base64')}`, key)).toThrow(
      TokenKeyError,
    );
    expect(() => decryptToken('garbage', key)).toThrow(TokenKeyError);
    expect(() => decryptToken('a:b:c', key)).toThrow(TokenKeyError);
  });

  it('rejects a truncated auth tag', () => {
    const [iv, tag, ct] = encryptToken('hello', key).split(':') as [string, string, string];
    const short = Buffer.from(tag, 'base64').subarray(0, 12).toString('base64');
    expect(() => decryptToken(`${iv}:${short}:${ct}`, key)).toThrow(TokenKeyError);
  });

  it('error message leaks neither input nor key', () => {
    expect(() => decryptToken('garbage', key)).toThrow("Stored access key can't be decrypted");
  });
});
