import { eq, schema } from '@cap/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../src/auth/password.js';
import { loadEnv } from '../src/env.js';
import { buildTestApp, testEnvSource } from './helpers/app.js';

function must<T>(v: T | undefined | null): T {
  if (v === undefined || v === null) throw new Error('expected a value');
  return v;
}

let clock = new Date('2026-12-01T10:00:00Z');
let t: Awaited<ReturnType<typeof buildTestApp>>;
let userId: string;
let ownerId: string;

beforeAll(async () => {
  t = await buildTestApp({ now: () => clock });
  const [u] = await t.db
    .insert(schema.users)
    .values({
      email: 'maya@example.com',
      name: 'Maya',
      passwordHash: await hashPassword('correct horse'),
    })
    .returning();
  userId = must(u).id;
  await t.db.insert(schema.users).values({
    email: 'gone@example.com',
    passwordHash: await hashPassword('correct horse'),
    disabledAt: new Date(),
  });
  const [o] = await t.db
    .insert(schema.users)
    .values({
      email: 'owner@example.com',
      passwordHash: await hashPassword('owner pass'),
      isOwner: true,
    })
    .returning();
  ownerId = must(o).id;
  const [w1, w2, w3] = await t.db
    .insert(schema.workspaces)
    .values([
      { name: 'Alpha', slug: 'alpha' },
      { name: 'Beta', slug: 'beta' },
      { name: 'Old', slug: 'old', archivedAt: new Date() },
    ])
    .returning();
  await t.db.insert(schema.workspaceMembers).values([
    { workspaceId: must(w1).id, userId, role: 'creator' },
    { workspaceId: must(w3).id, userId, role: 'admin' },
    { workspaceId: must(w2).id, userId: ownerId, role: 'approver' },
  ]);
});
afterAll(async () => {
  await t.teardown();
});

let ipCounter = 10;
const nextIp = () => `10.0.0.${ipCounter++}`;

function login(email: string, password: string, remoteAddress = nextIp()) {
  return t.app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { email, password },
    remoteAddress,
  });
}
const sidOf = (res: { cookies: Array<{ name: string; value: string }> }) =>
  res.cookies.find((c) => c.name === 'sid')?.value ?? '';
const me = (sid: string) =>
  t.app.inject({ method: 'GET', url: '/api/me', cookies: sid ? { sid } : {} });

describe('auth', () => {
  it('logs in, sets an httpOnly sid cookie and /api/me returns the user', async () => {
    const res = await login('maya@example.com', 'correct horse');
    expect(res.statusCode).toBe(200);
    const cookie = must(res.cookies.find((c) => c.name === 'sid'));
    expect(cookie.httpOnly).toBe(true);
    expect(cookie.sameSite).toBe('Lax');
    expect(cookie.path).toBe('/');
    expect(res.json().email).toBe('maya@example.com');

    const m = await me(cookie.value);
    expect(m.statusCode).toBe(200);
    expect(m.json()).toMatchObject({
      id: userId,
      email: 'maya@example.com',
      name: 'Maya',
      isOwner: false,
      workspaces: [{ name: 'Alpha', slug: 'alpha', role: 'creator' }],
    });
    expect(m.json().workspaces).toHaveLength(1);
  });

  it('stores only a hash of the session token', async () => {
    const res = await login('maya@example.com', 'correct horse');
    const rows = await t.db.select().from(schema.sessions);
    expect(rows.some((r) => r.tokenHash === sidOf(res))).toBe(false);
    expect(rows.length).toBeGreaterThan(0);
  });

  it('accepts a differently-cased, padded email', async () => {
    const res = await login('  MAYA@Example.COM ', 'correct horse');
    expect(res.statusCode).toBe(200);
  });

  it('gives an owner every non-archived workspace, role null when not a member', async () => {
    const res = await login('owner@example.com', 'owner pass');
    const m = await me(sidOf(res));
    const ws = m.json().workspaces as Array<{ slug: string; role: string | null }>;
    expect(ws.map((w) => w.slug).sort()).toEqual(['alpha', 'beta']);
    expect(must(ws.find((w) => w.slug === 'alpha')).role).toBeNull();
    expect(must(ws.find((w) => w.slug === 'beta')).role).toBe('approver');
  });

  it('rejects a wrong password and an unknown email with the same message', async () => {
    const a = await login('maya@example.com', 'nope');
    const b = await login('nobody@example.com', 'nope');
    expect(a.statusCode).toBe(401);
    expect(b.statusCode).toBe(401);
    expect(a.json().error.message).toBe('Email or password is wrong');
    expect(b.json()).toEqual(a.json());
  });

  it('rejects a disabled user', async () => {
    const res = await login('gone@example.com', 'correct horse');
    expect(res.statusCode).toBe(401);
    expect(res.json().error.message).toBe('Email or password is wrong');
  });

  it('rejects /api/me without a cookie', async () => {
    expect((await me('')).statusCode).toBe(401);
  });

  it('logout deletes the session and clears the cookie', async () => {
    const sid = sidOf(await login('maya@example.com', 'correct horse'));
    const out = await t.app.inject({ method: 'POST', url: '/api/auth/logout', cookies: { sid } });
    expect(out.statusCode).toBe(200);
    expect(out.cookies.find((c) => c.name === 'sid')?.value).toBe('');
    expect((await me(sid)).statusCode).toBe(401);
  });

  it('gives the cookie a fixed 400-day lifetime, so the server expiry alone decides', async () => {
    const res = await login('maya@example.com', 'correct horse');
    const cookie = must(res.cookies.find((c) => c.name === 'sid'));
    expect(cookie.maxAge).toBe(400 * 24 * 3600);
    expect(cookie.httpOnly).toBe(true);
    expect(cookie.sameSite).toBe('Lax');
  });

  it('rejects an expired session', async () => {
    const sid = sidOf(await login('maya@example.com', 'correct horse'));
    expect((await me(sid)).statusCode).toBe(200);
    const saved = clock;
    clock = new Date(saved.getTime() + 31 * 24 * 3600 * 1000);
    try {
      expect((await me(sid)).statusCode).toBe(401);
    } finally {
      clock = saved;
    }
  });

  it('rejects a session whose stored expiry has passed while the cookie is still held', async () => {
    const sid = sidOf(await login('maya@example.com', 'correct horse'));
    // Expire it server-side only: the browser cookie (400 days) would still be sent.
    await t.db
      .update(schema.sessions)
      .set({ expiresAt: new Date(clock.getTime() - 1000) })
      .where(eq(schema.sessions.userId, userId));
    const res = await me(sid);
    expect(res.statusCode).toBe(401);
    expect(res.json().error.code).toBe('unauthenticated');
  });

  it('slides the stored expiry forward on activity, at most once an hour', async () => {
    const saved = clock;
    const sid = sidOf(await login('maya@example.com', 'correct horse'));
    const read = async () => {
      const rows = await t.db.select().from(schema.sessions);
      return must(
        rows
          .filter((r) => r.userId === userId)
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0],
      );
    };
    const first = (await read()).expiresAt;
    clock = new Date(saved.getTime() + 10 * 60 * 1000);
    await me(sid);
    expect((await read()).expiresAt.getTime()).toBe(first.getTime());
    clock = new Date(saved.getTime() + 2 * 3600 * 1000);
    const refreshed = await me(sid);
    expect(refreshed.statusCode).toBe(200);
    // The cookie outlives the session, so nothing needs re-issuing.
    expect(refreshed.cookies.find((c) => c.name === 'sid')).toBeUndefined();
    expect((await read()).expiresAt.getTime()).toBe(clock.getTime() + 30 * 24 * 3600 * 1000);
    // Past the login-time expiry, alive only because activity slid it.
    clock = new Date(saved.getTime() + (30 * 24 + 1) * 3600 * 1000);
    expect((await me(sid)).statusCode).toBe(200);
    clock = saved;
  });

  it('rate limits the 11th attempt per IP + email with a plain-English 429', async () => {
    const ip = nextIp();
    for (let i = 0; i < 10; i++) {
      expect((await login('maya@example.com', 'wrong', ip)).statusCode).toBe(401);
    }
    const res = await login('maya@example.com', 'wrong', ip);
    expect(res.statusCode).toBe(429);
    expect(res.json()).toEqual({
      error: { code: 'rate_limited', message: 'Too many attempts. Try again in a few minutes.' },
    });
    // another email from the same IP is a separate bucket
    expect((await login('owner@example.com', 'owner pass', ip)).statusCode).toBe(200);
  });

  it('caps all failed attempts from one IP at 50 per window, across emails', async () => {
    const ip = nextIp();
    for (let i = 0; i < 50; i++) {
      expect((await login(`user${i}@example.com`, 'x', ip)).statusCode).toBe(401);
    }
    const res = await login('user51@example.com', 'x', ip);
    expect(res.statusCode).toBe(429);
    expect(res.json().error.code).toBe('rate_limited');
  });

  it('buckets by X-Forwarded-For when TRUST_PROXY_HOPS=1', async () => {
    const proxied = await buildTestApp({
      now: () => clock,
      env: loadEnv({ ...testEnvSource, TRUST_PROXY_HOPS: '1' }),
    });
    try {
      const attempt = (xff: string) =>
        proxied.app.inject({
          method: 'POST',
          url: '/api/auth/login',
          payload: { email: 'maya@example.com', password: 'x' },
          remoteAddress: '127.0.0.1',
          headers: { 'x-forwarded-for': xff },
        });
      for (let i = 0; i < 10; i++) expect((await attempt('203.0.113.1')).statusCode).toBe(401);
      expect((await attempt('203.0.113.1')).statusCode).toBe(429);
      expect((await attempt('203.0.113.2')).statusCode).toBe(401);
    } finally {
      await proxied.teardown();
    }
  });

  it('marks the cookie Secure in production', async () => {
    const prod = await buildTestApp({
      now: () => clock,
      env: loadEnv({ ...testEnvSource, NODE_ENV: 'production' }),
    });
    try {
      await prod.db.insert(schema.users).values({
        email: 'p@example.com',
        passwordHash: await hashPassword('pw'),
      });
      const res = await prod.app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: 'p@example.com', password: 'pw' },
        remoteAddress: nextIp(),
      });
      expect(res.cookies.find((c) => c.name === 'sid')?.secure).toBe(true);
    } finally {
      await prod.teardown();
    }
  });
});
