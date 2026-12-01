import { createHash, randomBytes } from 'node:crypto';
import { type Db, eq, schema } from '@cap/db';

export const SESSION_COOKIE = 'sid';
export const SESSION_TTL_MS = 30 * 24 * 3600 * 1000;
const REFRESH_AFTER_MS = 3600 * 1000;

export interface SessionUser {
  id: string;
  email: string;
  name: string | null;
  isOwner: boolean;
}

// Only the hash is stored, so a database leak does not hand out live sessions.
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export async function createSession(
  db: Db,
  userId: string,
  now: Date = new Date(),
): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
  await db
    .insert(schema.sessions)
    .values({ userId, tokenHash: hashToken(token), expiresAt, lastSeenAt: now });
  return { token, expiresAt };
}

export async function deleteSession(db: Db, token: string): Promise<void> {
  await db.delete(schema.sessions).where(eq(schema.sessions.tokenHash, hashToken(token)));
}

/** Resolves a cookie token to its user, sliding the expiry at most once an hour. */
export async function resolveSession(
  db: Db,
  token: string,
  now: Date = new Date(),
): Promise<{ user: SessionUser; expiresAt: Date; refreshed: boolean } | null> {
  const [row] = await db
    .select({
      sessionId: schema.sessions.id,
      expiresAt: schema.sessions.expiresAt,
      lastSeenAt: schema.sessions.lastSeenAt,
      id: schema.users.id,
      email: schema.users.email,
      name: schema.users.name,
      isOwner: schema.users.isOwner,
      disabledAt: schema.users.disabledAt,
    })
    .from(schema.sessions)
    .innerJoin(schema.users, eq(schema.users.id, schema.sessions.userId))
    .where(eq(schema.sessions.tokenHash, hashToken(token)));
  if (!row) return null;
  if (row.expiresAt <= now) {
    await db.delete(schema.sessions).where(eq(schema.sessions.id, row.sessionId));
    return null;
  }
  if (row.disabledAt) return null;
  let expiresAt = row.expiresAt;
  let refreshed = false;
  if (now.getTime() - row.lastSeenAt.getTime() >= REFRESH_AFTER_MS) {
    expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
    refreshed = true;
    await db
      .update(schema.sessions)
      .set({ lastSeenAt: now, expiresAt })
      .where(eq(schema.sessions.id, row.sessionId));
  }
  return {
    user: { id: row.id, email: row.email, name: row.name, isOwner: row.isOwner },
    expiresAt,
    refreshed,
  };
}

/** One definition of the cookie attributes, shared by login, sliding refresh and logout. */
export function sessionCookieOptions(secure: boolean) {
  return { httpOnly: true, secure, sameSite: 'lax' as const, path: '/' };
}
