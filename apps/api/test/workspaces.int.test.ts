import { eq, schema } from '@cap/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { recordAudit } from '../src/audit.js';
import { hashPassword } from '../src/auth/password.js';
import { slugCandidate, slugify } from '../src/workspaces/service.js';
import { buildTestApp } from './helpers/app.js';

function must<T>(v: T | undefined | null): T {
  if (v === undefined || v === null) throw new Error('expected a value');
  return v;
}

let failAudit = false;
let t: Awaited<ReturnType<typeof buildTestApp>>;
const ids: Record<string, string> = {};
const sids: Record<string, string> = {};
let ip = 10;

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
    remoteAddress: `10.1.0.${ip++}`,
  });
  sids[key] = must(res.cookies.find((c) => c.name === 'sid')).value;
}

const call = (
  who: string,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  url: string,
  payload?: object,
) => t.app.inject({ method, url, payload, cookies: { sid: must(sids[who]) } });

const auditCount = async (action: string) =>
  (await t.db.select().from(schema.auditLog).where(eq(schema.auditLog.action, action))).length;

beforeAll(async () => {
  t = await buildTestApp({
    audit: (tx, e) => {
      if (failAudit) throw new Error('audit down');
      return recordAudit(tx, e);
    },
  });
  for (const k of ['owner']) await mkUser(k, true);
  for (const k of ['admin1', 'admin2', 'creator1', 'approver1', 'other']) await mkUser(k);
  const [a, b] = await t.db
    .insert(schema.workspaces)
    .values([
      { name: 'Alpha', slug: 'alpha' },
      { name: 'Beta', slug: 'beta' },
      { name: 'Old', slug: 'old', archivedAt: new Date() },
    ])
    .returning();
  await t.db.insert(schema.workspaceMembers).values([
    { workspaceId: must(a).id, userId: must(ids.admin1), role: 'admin' },
    { workspaceId: must(a).id, userId: must(ids.creator1), role: 'creator' },
    { workspaceId: must(a).id, userId: must(ids.approver1), role: 'approver' },
    { workspaceId: must(b).id, userId: must(ids.other), role: 'admin' },
  ]);
  const [old] = await t.db
    .select()
    .from(schema.workspaces)
    .where(eq(schema.workspaces.slug, 'old'));
  await t.db
    .insert(schema.workspaceMembers)
    .values({ workspaceId: must(old).id, userId: must(ids.admin1), role: 'admin' });
});
afterAll(async () => {
  await t.teardown();
});

describe('slugify', () => {
  it('lower-cases, hyphenates, trims, caps at 60, falls back to brand', () => {
    expect(slugify('  Brand A! ')).toBe('brand-a');
    expect(slugify('!!!')).toBe('brand');
    expect(slugify('x'.repeat(80))).toHaveLength(60);
  });

  it('never produces a double hyphen when a suffix follows a truncated base', () => {
    const base = `${'a'.repeat(58)}-b`;
    expect(slugCandidate(base, 2)).toBe(`${'a'.repeat(58)}-2`);
    expect(slugCandidate('abc', 3)).toBe('abc-3');
    expect(slugCandidate('abc', 1)).toBe('abc');
  });
});

describe('create workspace', () => {
  it('Owner creates; duplicate names get -2, -3; one audit row each', async () => {
    const a = await call('owner', 'POST', '/api/workspaces', { name: 'Brand A' });
    expect(a.statusCode).toBe(201);
    expect(a.json().slug).toBe('brand-a');
    const b = await call('owner', 'POST', '/api/workspaces', { name: 'Brand A' });
    expect(b.json().slug).toBe('brand-a-2');
    const c = await call('owner', 'POST', '/api/workspaces', { name: 'Brand A' });
    expect(c.json().slug).toBe('brand-a-3');
    expect(await auditCount('workspace.create')).toBe(3);
  });

  it('survives concurrent creates with distinct slugs', async () => {
    const res = await Promise.all(
      [1, 2, 3, 4].map(() => call('owner', 'POST', '/api/workspaces', { name: 'Race' })),
    );
    expect(res.every((r) => r.statusCode === 201)).toBe(true);
    expect(new Set(res.map((r) => r.json().slug)).size).toBe(4);
  });

  it('is Owner only', async () => {
    const res = await call('admin1', 'POST', '/api/workspaces', { name: 'Nope' });
    expect(res.statusCode).toBe(403);
    expect(res.json().error).toEqual({
      code: 'forbidden',
      message: "You don't have permission to do that",
    });
  });
});

describe('workspace guard', () => {
  it('404s a non-member and a missing workspace with the same body', async () => {
    const a = await call('other', 'GET', '/api/workspaces/alpha');
    const b = await call('other', 'GET', '/api/workspaces/does-not-exist');
    expect(a.statusCode).toBe(404);
    expect(a.json()).toEqual({ error: { code: 'not_found', message: "We couldn't find that." } });
    expect(b.json()).toEqual(a.json());
  });

  it('lets any member read, and the Owner read anything', async () => {
    expect((await call('creator1', 'GET', '/api/workspaces/alpha')).json().role).toBe('creator');
    expect((await call('owner', 'GET', '/api/workspaces/alpha')).statusCode).toBe(200);
    expect((await call('creator1', 'GET', '/api/workspaces/alpha/members')).statusCode).toBe(200);
  });

  it('treats an archived workspace as missing for non-Owners only', async () => {
    expect((await call('admin1', 'GET', '/api/workspaces/old')).statusCode).toBe(404);
    expect((await call('owner', 'GET', '/api/workspaces/old')).statusCode).toBe(200);
  });

  it('requires a session', async () => {
    const res = await t.app.inject({ method: 'GET', url: '/api/workspaces/alpha' });
    expect(res.statusCode).toBe(401);
  });

  it('lists members without secrets', async () => {
    const res = await call('admin1', 'GET', '/api/workspaces/alpha/members');
    const rows = res.json() as Array<Record<string, unknown>>;
    expect(rows).toHaveLength(3);
    for (const row of rows) {
      expect(Object.keys(row).sort()).toEqual(['email', 'name', 'role', 'userId']);
    }
  });
});

describe('patch workspace', () => {
  it('lets an admin rename but not change allowSelfApproval; Owner can', async () => {
    const before = await auditCount('workspace.update');
    const ren = await call('admin1', 'PATCH', '/api/workspaces/alpha', { name: 'Alpha Co' });
    expect(ren.statusCode).toBe(200);
    expect(ren.json().name).toBe('Alpha Co');
    const self = await call('admin1', 'PATCH', '/api/workspaces/alpha', {
      allowSelfApproval: true,
    });
    expect(self.statusCode).toBe(403);
    const own = await call('owner', 'PATCH', '/api/workspaces/alpha', { allowSelfApproval: true });
    expect(own.statusCode).toBe(200);
    expect(own.json().allowSelfApproval).toBe(true);
    expect(await auditCount('workspace.update')).toBe(before + 2);
  });

  it('forbids a creator', async () => {
    const res = await call('creator1', 'PATCH', '/api/workspaces/alpha', { name: 'X' });
    expect(res.statusCode).toBe(403);
  });
});

describe('members', () => {
  it('forbids a creator from changing roles', async () => {
    const res = await call('creator1', 'PATCH', `/api/workspaces/alpha/members/${ids.approver1}`, {
      role: 'admin',
    });
    expect(res.statusCode).toBe(403);
  });

  it('changes a role and writes one audit row', async () => {
    const before = await auditCount('member.role_change');
    const res = await call('admin1', 'PATCH', `/api/workspaces/alpha/members/${ids.creator1}`, {
      role: 'approver',
    });
    expect(res.statusCode).toBe(200);
    expect(await auditCount('member.role_change')).toBe(before + 1);
    await call('admin1', 'PATCH', `/api/workspaces/alpha/members/${ids.creator1}`, {
      role: 'creator',
    });
  });

  it('refuses to demote or remove the last admin, even for the Owner', async () => {
    const msg = { code: 'last_admin', message: 'A brand needs at least one admin' };
    const demote = await call('admin1', 'PATCH', `/api/workspaces/alpha/members/${ids.admin1}`, {
      role: 'creator',
    });
    expect(demote.statusCode).toBe(409);
    expect(demote.json().error).toEqual(msg);
    const remove = await call('owner', 'DELETE', `/api/workspaces/alpha/members/${ids.admin1}`);
    expect(remove.statusCode).toBe(409);
    expect(remove.json().error).toEqual(msg);
    const ownerDemote = await call(
      'owner',
      'PATCH',
      `/api/workspaces/alpha/members/${ids.admin1}`,
      {
        role: 'approver',
      },
    );
    expect(ownerDemote.statusCode).toBe(409);
  });

  it('allows removing an admin when another remains, and the removed member gets 404 next', async () => {
    await call('admin1', 'PATCH', `/api/workspaces/alpha/members/${ids.approver1}`, {
      role: 'admin',
    });
    expect((await call('approver1', 'GET', '/api/workspaces/alpha')).statusCode).toBe(200);
    const before = await auditCount('member.remove');
    const res = await call('admin1', 'DELETE', `/api/workspaces/alpha/members/${ids.approver1}`);
    expect(res.statusCode).toBe(200);
    expect(await auditCount('member.remove')).toBe(before + 1);
    expect((await call('approver1', 'GET', '/api/workspaces/alpha')).statusCode).toBe(404);
  });

  it('404s a user who is not a member of the brand', async () => {
    const res = await call('admin1', 'DELETE', `/api/workspaces/alpha/members/${ids.other}`);
    expect(res.statusCode).toBe(404);
  });

  it('rolls the change back when the audit write fails', async () => {
    failAudit = true;
    try {
      const res = await call('admin1', 'PATCH', `/api/workspaces/alpha/members/${ids.creator1}`, {
        role: 'approver',
      });
      expect(res.statusCode).toBe(500);
    } finally {
      failAudit = false;
    }
    const [m] = await t.db
      .select()
      .from(schema.workspaceMembers)
      .where(eq(schema.workspaceMembers.userId, must(ids.creator1)));
    expect(must(m).role).toBe('creator');
  });
});

describe('concurrent last-admin protection', () => {
  async function twoAdmins(slug: string) {
    const [w] = await t.db.insert(schema.workspaces).values({ name: slug, slug }).returning();
    const wid = must(w).id;
    await t.db.insert(schema.workspaceMembers).values([
      { workspaceId: wid, userId: must(ids.admin1), role: 'admin' },
      { workspaceId: wid, userId: must(ids.admin2), role: 'admin' },
    ]);
    return wid;
  }
  const adminCount = async (wid: string) =>
    (
      await t.db
        .select()
        .from(schema.workspaceMembers)
        .where(eq(schema.workspaceMembers.workspaceId, wid))
    ).filter((m) => m.role === 'admin').length;

  it('two simultaneous demotions: one 200, one 409, one admin left', async () => {
    for (let i = 0; i < 5; i++) {
      const slug = `race-demote-${i}`;
      const wid = await twoAdmins(slug);
      const res = await Promise.all([
        call('owner', 'PATCH', `/api/workspaces/${slug}/members/${ids.admin1}`, {
          role: 'creator',
        }),
        call('owner', 'PATCH', `/api/workspaces/${slug}/members/${ids.admin2}`, {
          role: 'creator',
        }),
      ]);
      expect(res.map((r) => r.statusCode).sort()).toEqual([200, 409]);
      expect(await adminCount(wid)).toBe(1);
    }
  });

  it('one demotion racing one removal: one 200, one 409, one admin left', async () => {
    for (let i = 0; i < 5; i++) {
      const slug = `race-mixed-${i}`;
      const wid = await twoAdmins(slug);
      const res = await Promise.all([
        call('owner', 'PATCH', `/api/workspaces/${slug}/members/${ids.admin1}`, {
          role: 'creator',
        }),
        call('owner', 'DELETE', `/api/workspaces/${slug}/members/${ids.admin2}`),
      ]);
      expect(res.map((r) => r.statusCode).sort()).toEqual([200, 409]);
      expect(await adminCount(wid)).toBe(1);
    }
  });
});
