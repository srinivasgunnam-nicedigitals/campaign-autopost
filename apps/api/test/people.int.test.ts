import { eq, schema } from '@cap/db';
import type { EmailJob, PeopleList, Role } from '@cap/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../src/auth/password.js';
import { buildTestApp } from './helpers/app.js';

function must<T>(v: T | undefined | null): T {
  if (v === undefined || v === null) throw new Error('expected a value');
  return v;
}

let t: Awaited<ReturnType<typeof buildTestApp>>;
const jobs: EmailJob[] = [];
const sids: Record<string, string> = {};
const ids: Record<string, string> = {};
const brand: Record<'alpha' | 'beta' | 'gamma' | 'old', string> = {
  alpha: '',
  beta: '',
  gamma: '',
  old: '',
};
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
    remoteAddress: `10.4.0.${ip++}`,
  });
  sids[key] = must(res.cookies.find((c) => c.name === 'sid')).value;
}

type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';
const call = (who: string, method: Method, url: string, payload?: object) =>
  t.app.inject({ method, url, payload, cookies: { sid: must(sids[who]) } });
let anonIp = 10;
// A fresh address each time, so the invite rate limit never decides a test.
const anon = (method: Method, url: string, payload?: object) =>
  t.app.inject({ method, url, payload, remoteAddress: `10.5.0.${anonIp++}` });

const give = (name: keyof typeof brand, role: Role) => ({ workspaceId: brand[name], role });
const invite = (email: string, brands: object[], who = 'owner') =>
  call(who, 'POST', '/api/people/invites', { email, brands });
const access = (userId: string, brands: object[], who = 'owner') =>
  call(who, 'PUT', `/api/people/${userId}/access`, { brands });
const lastToken = () => must(must(jobs[jobs.length - 1]).link.split('/invite/')[1]);
const people = async () => (await call('owner', 'GET', '/api/people')).json() as PeopleList;
const memberships = async (userId: string) =>
  (
    await t.db
      .select()
      .from(schema.workspaceMembers)
      .where(eq(schema.workspaceMembers.userId, userId))
  )
    .map((m) => `${Object.entries(brand).find(([, id]) => id === m.workspaceId)?.[0]}:${m.role}`)
    .sort();
const userByEmail = async (email: string) =>
  (await t.db.select().from(schema.users).where(eq(schema.users.email, email)))[0];
const audits = async (action: string, targetId: string) =>
  (await t.db.select().from(schema.auditLog).where(eq(schema.auditLog.action, action))).filter(
    (a) => a.targetId === targetId,
  );
const accept = (token: string, name = 'New Person') =>
  anon('POST', `/api/invites/${token}/accept`, { name, password: 'a-long-password' });

beforeAll(async () => {
  t = await buildTestApp({
    queue: {
      enqueue: async (j) => {
        jobs.push(j);
      },
    },
  });
  await mkUser('owner', true);
  await mkUser('boss2', true);
  for (const k of ['admin1', 'approver1', 'creator1', 'mover', 'racer', 'leaver']) await mkUser(k);
  const rows = await t.db
    .insert(schema.workspaces)
    .values([
      { name: 'Alpha', slug: 'alpha' },
      { name: 'Beta', slug: 'beta' },
      { name: 'Gamma', slug: 'gamma' },
      { name: 'Old', slug: 'old', archivedAt: new Date() },
    ])
    .returning();
  for (const w of rows) brand[w.slug as keyof typeof brand] = w.id;
  await t.db.insert(schema.workspaceMembers).values([
    { ...give('alpha', 'admin'), userId: must(ids.admin1) },
    { ...give('alpha', 'approver'), userId: must(ids.approver1) },
    { ...give('alpha', 'creator'), userId: must(ids.creator1) },
  ]);
});
afterAll(async () => {
  await t.teardown();
});

describe('who may use People', () => {
  const routes = (): [Method, string, object?][] => [
    ['GET', '/api/people'],
    ['POST', '/api/people/invites', { email: 'x@example.com', brands: [give('alpha', 'creator')] }],
    ['PUT', `/api/people/${ids.creator1}/access`, { brands: [] }],
    ['POST', '/api/people/invites/00000000-0000-4000-8000-000000000000/resend'],
    ['DELETE', '/api/people/invites/00000000-0000-4000-8000-000000000000'],
  ];

  it('is the Owner only', async () => {
    jobs.length = 0;
    for (const [method, url, body] of routes()) {
      for (const who of ['admin1', 'approver1', 'creator1']) {
        expect((await call(who, method, url, body)).statusCode, `${who} ${method} ${url}`).toBe(
          403,
        );
      }
      expect((await anon(method, url, body)).statusCode, `anon ${method} ${url}`).toBe(401);
    }
    expect(jobs).toHaveLength(0);
    expect(await memberships(must(ids.creator1))).toEqual(['alpha:creator']);
  });

  it('lists people with their brands, and the brands that can be given out', async () => {
    const list = await people();
    expect(list.brands.map((b) => b.name)).toEqual(['Alpha', 'Beta', 'Gamma']);
    const creator = must(list.people.find((p) => p.userId === ids.creator1));
    expect(creator.brands).toEqual([
      { workspaceId: brand.alpha, name: 'Alpha', slug: 'alpha', role: 'creator' },
    ]);
    expect(list.people.find((p) => p.userId === ids.owner)?.isOwner).toBe(true);
    expect(JSON.stringify(list)).not.toMatch(/password|hash/i);
  });
});

describe('inviting a new person', () => {
  it('one invite grants exactly the ticked brands, once, and never makes an Owner', async () => {
    jobs.length = 0;
    const res = await invite('New.One@Example.com', [
      give('alpha', 'creator'),
      give('beta', 'approver'),
    ]);
    expect(res.statusCode).toBe(201);
    expect(res.json()).toEqual({
      result: 'invited',
      email: 'new.one@example.com',
      emailQueued: true,
    });
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ kind: 'invite', workspaceName: 'Alpha, Beta' });
    const token = lastToken();
    expect((await anon('GET', `/api/invites/${token}`)).json()).toEqual({
      email: 'new.one@example.com',
      kind: 'brands',
      brands: [
        { name: 'Alpha', role: 'creator' },
        { name: 'Beta', role: 'approver' },
      ],
    });
    const pending = (await people()).invites.find((i) => i.email === 'new.one@example.com');
    expect(pending?.brands.map((b) => `${b.slug}:${b.role}`)).toEqual([
      'alpha:creator',
      'beta:approver',
    ]);

    const accepted = await accept(token);
    expect(accepted.statusCode).toBe(200);
    expect(accepted.json()).toMatchObject({ isOwner: false, workspaceSlug: 'alpha' });
    const user = must(await userByEmail('new.one@example.com'));
    expect(user.isOwner).toBe(false);
    expect(await memberships(user.id)).toEqual(['alpha:creator', 'beta:approver']);
    expect((await accept(token)).statusCode).toBe(410);
  });

  it('refuses an unknown or archived brand and stores nothing', async () => {
    jobs.length = 0;
    for (const bad of [
      give('old', 'creator'),
      { workspaceId: '00000000-0000-4000-8000-000000000000', role: 'creator' },
    ]) {
      const res = await invite('nobody@example.com', [give('alpha', 'creator'), bad]);
      expect(res.statusCode).toBe(404);
    }
    expect(jobs).toHaveLength(0);
    expect((await people()).invites.find((i) => i.email === 'nobody@example.com')).toBeUndefined();
  });

  it('leaves exactly one live link when two invites arrive together', async () => {
    jobs.length = 0;
    const res = await Promise.all([
      invite('twin@example.com', [give('alpha', 'creator')]),
      invite('twin@example.com', [give('beta', 'creator')]),
    ]);
    expect(res.map((r) => r.statusCode)).toEqual([201, 201]);
    const codes = [];
    for (const j of jobs) {
      codes.push((await anon('GET', `/api/invites/${j.link.split('/invite/')[1]}`)).statusCode);
    }
    expect(codes.sort()).toEqual([200, 410]);
  });

  it('skips a brand that was archived after the invite was sent', async () => {
    jobs.length = 0;
    const [temp] = await t.db
      .insert(schema.workspaces)
      .values({ name: 'Temp', slug: 'temp' })
      .returning();
    await invite('late.joiner@example.com', [
      give('alpha', 'creator'),
      { workspaceId: must(temp).id, role: 'admin' },
    ]);
    await t.db
      .update(schema.workspaces)
      .set({ archivedAt: new Date() })
      .where(eq(schema.workspaces.id, must(temp).id));
    expect((await accept(lastToken())).statusCode).toBe(200);
    const user = must(await userByEmail('late.joiner@example.com'));
    expect(await memberships(user.id)).toEqual(['alpha:creator']);
  });

  it('can be sent again, which replaces the link, and cancelled', async () => {
    jobs.length = 0;
    await invite('resend@example.com', [give('beta', 'creator')]);
    const first = lastToken();
    const idOf = async () =>
      must((await people()).invites.find((i) => i.email === 'resend@example.com')).id;
    const res = await call('owner', 'POST', `/api/people/invites/${await idOf()}/resend`);
    expect(res.json()).toEqual({ emailQueued: true });
    const second = lastToken();
    expect((await anon('GET', `/api/invites/${first}`)).statusCode).toBe(410);
    expect((await anon('GET', `/api/invites/${second}`)).statusCode).toBe(200);

    const id = await idOf();
    expect((await call('owner', 'DELETE', `/api/people/invites/${id}`)).statusCode).toBe(200);
    expect((await anon('GET', `/api/invites/${second}`)).statusCode).toBe(410);
    expect((await call('owner', 'DELETE', `/api/people/invites/${id}`)).statusCode).toBe(404);
    expect((await call('owner', 'POST', `/api/people/invites/${id}/resend`)).statusCode).toBe(404);
  });
});

describe('someone who already has an account', () => {
  it('gets the brands at once, keeping the others, whatever the capitals', async () => {
    jobs.length = 0;
    await invite('mover@example.com', [give('gamma', 'creator')]);
    const res = await invite('MOVER@Example.com', [give('beta', 'approver')]);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ result: 'added', email: 'mover@example.com' });
    expect(jobs).toHaveLength(0);
    expect(await memberships(must(ids.mover))).toEqual(['beta:approver', 'gamma:creator']);
    expect((await people()).invites.find((i) => i.email === 'mover@example.com')).toBeUndefined();
    expect((await call('mover', 'GET', '/api/workspaces/beta')).statusCode).toBe(200);
  });

  it('closes an invite that was open for them', async () => {
    jobs.length = 0;
    await invite('joins.later@example.com', [give('alpha', 'creator')]);
    const token = lastToken();
    await mkUser('joins.later');
    const res = await invite('joins.later@example.com', [give('beta', 'creator')]);
    expect(res.json().result).toBe('added');
    expect((await anon('GET', `/api/invites/${token}`)).statusCode).toBe(410);
  });
});

describe('editing access', () => {
  it('replaces the set, and takes effect on the next request', async () => {
    const id = must(ids.leaver);
    expect((await access(id, [give('alpha', 'creator'), give('beta', 'admin')])).statusCode).toBe(
      200,
    );
    expect((await call('leaver', 'GET', '/api/workspaces/alpha')).statusCode).toBe(200);
    expect((await access(id, [give('beta', 'creator')])).statusCode).toBe(200);
    expect(await memberships(id)).toEqual(['beta:creator']);
    expect((await call('leaver', 'GET', '/api/workspaces/alpha')).statusCode).toBe(404);
    expect(await audits('member.add', id)).toHaveLength(2);
    expect(await audits('member.role_change', id)).toHaveLength(1);
    expect(await audits('member.remove', id)).toHaveLength(1);
    // No brands is allowed: the person can still sign in and sees nothing.
    expect((await access(id, [])).statusCode).toBe(200);
    expect((await call('leaver', 'GET', '/api/me')).json().workspaces).toEqual([]);
  });

  it('leaves a membership of an archived brand alone', async () => {
    const id = must(ids.leaver);
    await t.db.insert(schema.workspaceMembers).values({ ...give('old', 'creator'), userId: id });
    await access(id, [give('alpha', 'creator')]);
    expect(await memberships(id)).toEqual(['alpha:creator', 'old:creator']);
  });

  it('404s an unknown person or an archived brand and changes nothing', async () => {
    const unknown = await access('00000000-0000-4000-8000-000000000000', []);
    expect(unknown.statusCode).toBe(404);
    const archived = await access(must(ids.creator1), [give('old', 'creator')]);
    expect(archived.statusCode).toBe(404);
    expect(await memberships(must(ids.creator1))).toEqual(['alpha:creator']);
  });

  it('never leaves a mix of two saves made together', async () => {
    const id = must(ids.racer);
    const one = ['alpha:creator', 'beta:creator'];
    const two = ['gamma:admin'];
    for (let i = 0; i < 5; i++) {
      const res = await Promise.all([
        access(id, [give('alpha', 'creator'), give('beta', 'creator')]),
        access(id, [give('gamma', 'admin')]),
      ]);
      expect(res.map((r) => r.statusCode)).toEqual([200, 200]);
      expect([one, two]).toContainEqual(await memberships(id));
    }
  });

  it('refuses to invite or edit an Owner', async () => {
    const invited = await invite('boss2@example.com', [give('alpha', 'creator')]);
    const edited = await access(must(ids.boss2), []);
    for (const res of [invited, edited]) {
      expect(res.statusCode).toBe(409);
      expect(res.json().error.code).toBe('already_owner');
    }
  });
});

describe('audit of cancelled invites', () => {
  const idOfInvite = async (email: string) =>
    must((await people()).invites.find((i) => i.email === email)).id;

  it('records a cancel even when none of its brands are left', async () => {
    const [gone] = await t.db
      .insert(schema.workspaces)
      .values({ name: 'Gone', slug: 'gone' })
      .returning();
    await invite('orphan@example.com', [{ workspaceId: must(gone).id, role: 'creator' }]);
    const id = await idOfInvite('orphan@example.com');
    await t.db
      .update(schema.workspaces)
      .set({ archivedAt: new Date() })
      .where(eq(schema.workspaces.id, must(gone).id));
    expect((await call('owner', 'DELETE', `/api/people/invites/${id}`)).statusCode).toBe(200);
    expect(await audits('invite.revoke', id)).toHaveLength(1);
  });

  it('records an invite closed by adding the person directly, even with nothing to add', async () => {
    await invite('already@example.com', [give('alpha', 'creator')]);
    const id = await idOfInvite('already@example.com');
    await mkUser('already');
    await t.db
      .insert(schema.workspaceMembers)
      .values({ ...give('alpha', 'creator'), userId: must(ids.already) });
    expect((await invite('already@example.com', [give('alpha', 'creator')])).statusCode).toBe(200);
    expect(await audits('invite.revoke', id)).toHaveLength(1);
  });
});
