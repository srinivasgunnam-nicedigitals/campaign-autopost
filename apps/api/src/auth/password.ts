import { hash, verify } from '@node-rs/argon2';

// @node-rs/argon2 defaults to Argon2id; the parameters are embedded in the hash,
// so they can be raised later without invalidating stored passwords.
export function hashPassword(pw: string): Promise<string> {
  return hash(pw);
}

export async function verifyPassword(hashed: string, pw: string): Promise<boolean> {
  try {
    return await verify(hashed, pw);
  } catch {
    // A malformed stored hash must read as "wrong password", not a 500.
    return false;
  }
}
