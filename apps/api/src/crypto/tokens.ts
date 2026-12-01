import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/** Wrong key, tampered or malformed stored value. Deliberately carries no input or key material. */
export class TokenKeyError extends Error {
  constructor() {
    super("Stored access key can't be decrypted");
    this.name = 'TokenKeyError';
  }
}

/** AES-256-GCM; output `base64(iv):base64(tag):base64(ciphertext)`. */
export function encryptToken(plain: string, keyB64: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(keyB64, 'base64'), iv);
  const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), ct].map((b) => b.toString('base64')).join(':');
}

export function decryptToken(enc: string, keyB64: string): string {
  try {
    const parts = enc.split(':');
    if (parts.length !== 3) throw new TokenKeyError();
    const [iv, tag, ct] = parts.map((p) => Buffer.from(p, 'base64')) as [Buffer, Buffer, Buffer];
    if (iv.length !== 12 || tag.length !== 16) throw new TokenKeyError();
    const decipher = createDecipheriv('aes-256-gcm', Buffer.from(keyB64, 'base64'), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
  } catch {
    throw new TokenKeyError();
  }
}
