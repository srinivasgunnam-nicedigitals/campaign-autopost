import { createHash } from 'node:crypto';
import { eq, schema } from '@cap/db';
import type { EmailJob } from '@cap/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../src/auth/password.js';
import { buildTestApp } from './helpers/app.js';

function must<T>(v: T | undefined | null): T {
  if (v === undefined || v === null) throw new Error('expected a value');
  return v;
}

const EXPIRED = 'This invite link has expired or was already used';
const WEEK = 7 * 24 * 3600 * 1000;
let t: Awaited<ReturnType<typeof buildTestApp>>;
let clock = new Date();
const jobs: EmailJob[] = [];
const sids: Record<string, string> = {};
const ids: Record<string, string> = {};
let ip = 10;
let wsId = '';

async function mkUser(key: string, isOwner = false) {
  const [u] = await t.db
    .insert(schema.users)
    .values({
      email: `${key}@example.com`,
      name: key,
      passwordHash: await hashPassword('pw-pw-pw-pw'),
      isOwner,
    })
    .returning();
  ids[key] = must(u).id;
  const res = await t.app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { email: `${key}@example.com`, password: 'pw-pw-pw-pw' },
    remoteAddress: `10.2.0.${ip++}`,
  });
  sids[key] = must(res.cookies.find((c) => c.name === 'sid')).value;
}

const call = (who: string, method: 'GET' | 'POST', url: string, payload?: object) =>
  t.app.inject({ method, url, payload, cookies: { sid: must(sids[who]) } });
const anon = (method: 'GET' | 'POST', url: string, payload?: object) =>
  t.app.inject({ method, url, payload });

const tokenOf = (job: EmailJob) => must(job.link.split('/invite/')[1]);
const lastJob = () => must(jobs[jobs.length - 1]);
const auditCount = async (action: string) =>
  (await t.db.select().from(schema.auditLog).where(eq(schema.auditLog.action, action))).length;
const usersWith = async (email: string) =>
  (await t.db.select().from(schema.users)).filter((u) => u.email === email);

beforeAll(async () => {
  t = await buildTestApp({
    now: () => clock,
    queue: {
      enqueue: async (j) => {
        jobs.push(j);
      },
    },
  });
  clock = new Date();
  await mkUser('owner', true);
  for (const k of ['admin1', 'creator1', 'outsider']) await mkUser(k);
  const [w] = await t.db
    .insert(schema.workspaces)
    .values({ name: 'Alpha & Co', slug: 'alpha' })
    .returning();
  wsId = must(w).id;
  await t.db.insert(schema.workspaceMembers).values([
    { workspaceId: wsId, userId: must(ids.admin1), role: 'admin' },
    { workspaceId: wsId, userId: must(ids.creator1), role: 'creator' },
  ]);
});
afterAll(async () => {
  await t.teardown();
});

describe('creating invites', () => {
  it('enqueues one job with the right link and stores only the hash', async () => {
    jobs.length = 0;
    const res = await call('admin1', 'POST', '/api/workspaces/alpha/invites', {
      email: 'New1@Example.com',
      role: 'creator',
    });
    expect(res.statusCode).toBe(201);
    expect(jobs).toHaveLength(1);
    const job = lastJob();
    expect(job).toMatchObject({
      kind: 'invite',
      to: 'new1@example.com',
      inviterName: 'admin1',
      workspaceName: 'Alpha & Co',
    });
    expect(job.link.startsWith('http://localhost:3000/invite/')).toBe(true);
    const token = tokenOf(job);
    const hash = createHash('sha256').update(token).digest('hex');
    const [row] = await t.db
      .select()
      .from(schema.invites)
      .where(eq(schema.invites.tokenHash, hash));
    expect(row?.workspaceId).toBe(wsId);
    expect(row?.role).toBe('creator');
    expect(row?.expiresAt.getTime()).toBe(clock.getTime() + WEEK);
    expect(JSON.stringify(await t.db.select().from(schema.invites))).not.toContain(token);
    expect(await auditCount('invite.create')).toBeGreaterThan(0);
  });

  it('is forbidden for a creator and 404 for a non-member', async () => {
    jobs.length = 0;
    const body = { email: 'x@example.com', role: 'creator' };
    expect((await call('creator1', 'POST', '/api/workspaces/alpha/invites', body)).statusCode).toBe(
      403,
    );
    expect((await call('outsider', 'POST', '/api/workspaces/alpha/invites', body)).statusCode).toBe(
      404,
    );
    expect(jobs).toHaveLength(0);
  });

  it('rejects an email that is already a member with 409', async () => {
    const res = await call('admin1', 'POST', '/api/workspaces/alpha/invites', {
      email: 'creator1@example.com',
      role: 'creator',
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toEqual({
      code: 'already_member',
      message: "Already on this brand's team",
    });
  });

  it('replaces a pending invite for the same email and brand', async () => {
    jobs.length = 0;
    const body = { email: 'twice@example.com', role: 'creator' };
    await call('admin1', 'POST', '/api/workspaces/alpha/invites', body);
    const first = tokenOf(lastJob());
    await call('admin1', 'POST', '/api/workspaces/alpha/invites', body);
    const second = tokenOf(lastJob());
    expect((await anon('GET', `/api/invites/${first}`)).statusCode).toBe(410);
    expect((await anon('GET', `/api/invites/${second}`)).statusCode).toBe(200);
  });

  it('two concurrent re-invites leave exactly one live token', async () => {
    jobs.length = 0;
    const body = { email: 'conc@example.com', role: 'creator' };
    const res = await Promise.all([
      call('admin1', 'POST', '/api/workspaces/alpha/invites', body),
      call('admin1', 'POST', '/api/workspaces/alpha/invites', body),
    ]);
    expect(res.map((r) => r.statusCode)).toEqual([201, 201]);
    expect(jobs).toHaveLength(2);
    const live = [];
    for (const j of jobs) live.push((await anon('GET', `/api/invites/${tokenOf(j)}`)).statusCode);
    expect(live.sort()).toEqual([200, 410]);
  });

  it('only the Owner can create an Owner invite', async () => {
    jobs.length = 0;
    expect(
      (await call('admin1', 'POST', '/api/invites/owner', { email: 'o@example.com' })).statusCode,
    ).toBe(403);
    const res = await call('owner', 'POST', '/api/invites/owner', { email: 'o@example.com' });
    expect(res.statusCode).toBe(201);
    expect(lastJob().workspaceName).toBeNull();
  });
});

describe('looking up and accepting', () => {
  async function invite(email: string, role = 'creator') {
    jobs.length = 0;
    const res = await call('admin1', 'POST', '/api/workspaces/alpha/invites', { email, role });
    expect(res.statusCode).toBe(201);
    return tokenOf(lastJob());
  }

  it('GET returns the email, brand and role; unknown token is 410', async () => {
    const token = await invite('look@example.com', 'approver');
    const res = await anon('GET', `/api/invites/${token}`);
    expect(res.json()).toEqual({
      email: 'look@example.com',
      workspaceName: 'Alpha & Co',
      role: 'approver',
    });
    const bad = await anon('GET', '/api/invites/nope');
    expect(bad.statusCode).toBe(410);
    expect(bad.json().error).toEqual({ code: 'invite_expired', message: EXPIRED });
  });

  it('creates the user, adds membership, logs in; second accept is 410', async () => {
    const token = await invite('fresh@example.com');
    const body = { name: 'Fresh', password: 'a-long-password' };
    const res = await anon('POST', `/api/invites/${token}/accept`, body);
    expect(res.statusCode).toBe(200);
    const cookie = must(res.cookies.find((c) => c.name === 'sid'));
    expect(cookie.maxAge).toBe(400 * 24 * 3600);
    const sid = cookie.value;
    const me = await t.app.inject({ method: 'GET', url: '/api/me', cookies: { sid } });
    expect(me.json().email).toBe('fresh@example.com');
    expect(me.json().workspaces.map((w: { slug: string }) => w.slug)).toContain('alpha');
    const again = await anon('POST', `/api/invites/${token}/accept`, body);
    expect(again.statusCode).toBe(410);
    expect(again.json().error).toEqual({ code: 'invite_expired', message: EXPIRED });
    expect(await auditCount('invite.accept')).toBeGreaterThan(0);
  });

  it('rejects after 7 days', async () => {
    const token = await invite('late@example.com');
    const real = clock;
    clock = new Date(real.getTime() + WEEK + 1000);
    try {
      const res = await anon('POST', `/api/invites/${token}/accept`, {
        name: 'Late',
        password: 'a-long-password',
      });
      expect(res.statusCode).toBe(410);
      expect((await anon('GET', `/api/invites/${token}`)).statusCode).toBe(410);
    } finally {
      clock = real;
    }
    expect(await usersWith('late@example.com')).toHaveLength(0);
  });

  it('two concurrent accepts create exactly one user', async () => {
    const token = await invite('race@example.com');
    const body = { name: 'Race', password: 'a-long-password' };
    const results = await Promise.all([
      anon('POST', `/api/invites/${token}/accept`, body),
      anon('POST', `/api/invites/${token}/accept`, body),
    ]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 410]);
    expect(await usersWith('race@example.com')).toHaveLength(1);
  });

  it('a 9-character password is a 400 and does not consume the invite', async () => {
    const token = await invite('short@example.com');
    const res = await anon('POST', `/api/invites/${token}/accept`, {
      name: 'Short',
      password: '123456789',
    });
    expect(res.statusCode).toBe(400);
    expect((await anon('GET', `/api/invites/${token}`)).statusCode).toBe(200);
  });

  it('a new user must send name and password', async () => {
    const token = await invite('empty@example.com');
    expect((await anon('POST', `/api/invites/${token}/accept`, {})).statusCode).toBe(400);
    expect((await anon('GET', `/api/invites/${token}`)).statusCode).toBe(200);
  });

  it('an existing account must be logged in as that user (409 login_required)', async () => {
    const token = await invite('outsider@example.com');
    const anonRes = await anon('POST', `/api/invites/${token}/accept`, {});
    expect(anonRes.statusCode).toBe(409);
    expect(anonRes.json().error).toEqual({
      code: 'login_required',
      message: 'Log in as outsider@example.com to accept this invite',
    });
    const wrong = await call('creator1', 'POST', `/api/invites/${token}/accept`, {});
    expect(wrong.statusCode).toBe(409);
    expect(wrong.json().error.code).toBe('login_required');
    // Not consumed, not attached.
    expect((await anon('GET', `/api/invites/${token}`)).statusCode).toBe(200);
    const right = await call('outsider', 'POST', `/api/invites/${token}/accept`, {});
    expect(right.statusCode).toBe(200);
    const members = await t.db
      .select()
      .from(schema.workspaceMembers)
      .where(eq(schema.workspaceMembers.userId, must(ids.outsider)));
    expect(members.map((m) => m.workspaceId)).toContain(wsId);
  });

  it('an Owner invite makes a new user an Owner', async () => {
    jobs.length = 0;
    await call('owner', 'POST', '/api/invites/owner', { email: 'boss@example.com' });
    const token = tokenOf(lastJob());
    const res = await anon('POST', `/api/invites/${token}/accept`, {
      name: 'Boss',
      password: 'a-long-password',
    });
    expect(res.statusCode).toBe(200);
    const [u] = await usersWith('boss@example.com');
    expect(u?.isOwner).toBe(true);
  });
});

describe('abuse limits', () => {
  it('rate-limits lookups and accepts per IP: the 21st is 429', async () => {
    for (const [method, suffix] of [
      ['GET', ''],
      ['POST', '/accept'],
    ] as const) {
      const codes: number[] = [];
      for (let i = 0; i < 21; i++) {
        const res = await t.app.inject({
          method,
          url: `/api/invites/nope${suffix}`,
          payload: method === 'POST' ? {} : undefined,
          remoteAddress: '10.9.9.9',
        });
        codes.push(res.statusCode);
        if (i === 20) expect(res.json().error.code).toBe('rate_limited');
      }
      expect(codes.slice(0, 20).every((c) => c === 410)).toBe(true);
      expect(codes[20]).toBe(429);
    }
  });
});

describe('logging', () => {
  it('never writes an invite token to the logs', async () => {
    const lines: string[] = [];
    const sent: EmailJob[] = [];
    const lt = await buildTestApp({
      logger: true,
      logStream: { write: (c) => void lines.push(c) },
      queue: { enqueue: async (j) => void sent.push(j) },
    });
    try {
      const [o] = await lt.db
        .insert(schema.users)
        .values({
          email: 'logowner@example.com',
          name: 'L',
          passwordHash: await hashPassword('pw-pw-pw-pw'),
          isOwner: true,
        })
        .returning();
      const login = await lt.app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: 'logowner@example.com', password: 'pw-pw-pw-pw' },
      });
      const sid = must(login.cookies.find((c) => c.name === 'sid')).value;
      await lt.app.inject({
        method: 'POST',
        url: '/api/invites/owner',
        payload: { email: 'logged@example.com' },
        cookies: { sid },
      });
      const token = tokenOf(must(sent[0]));
      await lt.app.inject({ method: 'GET', url: `/api/invites/${token}?x=1` });
      // Short password: validation error log path as well as the normal request log.
      await lt.app.inject({
        method: 'POST',
        url: `/api/invites/${token}/accept`,
        payload: { name: 'N', password: 'short' },
      });
      await lt.app.inject({ method: 'GET', url: `/api/invites/${token}/missing-route` });
      expect(must(o).id).toBeTruthy();
      const out = lines.join('');
      expect(out).toContain('/api/invites/');
      expect(out).not.toContain(token);
    } finally {
      await lt.teardown();
    }
  });
});
