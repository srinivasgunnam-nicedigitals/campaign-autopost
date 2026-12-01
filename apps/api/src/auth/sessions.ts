import { createHash, randomBytes } from 'node:crypto';
import { type Db, eq, schema } from '@cap/db';

export const SESSION_COOKIE = 'sid';
export const SESSION_TTL_MS = 30 * 24 * 3600 * 1000;
/**
 * The cookie lives as long as browsers allow (400 days) and never moves. The session row's
 * expiresAt (30 days, sliding) is the only expiry that counts: most page loads reach the API
 * through the web's server, which cannot pass a re-issued cookie back to the browser, so a
 * cookie that carried the 30 days would log daily users out on day 30.
 */
export const SESSION_COOKIE_MAX_AGE_S = 400 * 24 * 3600;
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
): Promise<{ user: SessionUser } | null> {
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
  if (now.getTime() - row.lastSeenAt.getTime() >= REFRESH_AFTER_MS) {
    await db
      .update(schema.sessions)
      .set({ lastSeenAt: now, expiresAt: new Date(now.getTime() + SESSION_TTL_MS) })
      .where(eq(schema.sessions.id, row.sessionId));
  }
  return { user: { id: row.id, email: row.email, name: row.name, isOwner: row.isOwner } };
}

/** One definition of the cookie attributes, shared by login, invite acceptance and logout. */
export function sessionCookieOptions(secure: boolean) {
  return { httpOnly: true, secure, sameSite: 'lax' as const, path: '/' };
}

/** Attributes for setting a new session cookie: the shared ones plus the fixed lifetime. */
export function newSessionCookieOptions(secure: boolean) {
  return { ...sessionCookieOptions(secure), maxAge: SESSION_COOKIE_MAX_AGE_S };
}
