import { eq, schema } from '@cap/db';
import { AccountCheckResult } from '@cap/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { hashPassword } from '../src/auth/password.js';
import { decryptToken, encryptToken } from '../src/crypto/tokens.js';
import type { GraphClient, Storage } from '../src/deps.js';
import { discoverAssets } from '../src/meta/discover.js';
import { GraphError } from '../src/meta/graph.js';
import { buildTestApp, testEnvSource } from './helpers/app.js';

function must<T>(v: T | undefined | null): T {
  if (v === undefined || v === null) throw new Error('expected a value');
  return v;
}

const KEY = testEnvSource.TOKEN_ENC_KEY;
const SYSTEM_TOKEN = 'GOOD-SYSTEM-TOKEN-abc123';
const NEW_SYSTEM_TOKEN = 'ROTATED-SYSTEM-TOKEN-def456';
const PAGE1_TOKEN = 'PAGE-TOKEN-p1-secret';
const PAGE2_TOKEN = 'PAGE-TOKEN-p2-secret';
const NEW_PAGE2_TOKEN = 'PAGE-TOKEN-p2-rotated-secret';
const SECRETS = [
  SYSTEM_TOKEN,
  NEW_SYSTEM_TOKEN,
  PAGE1_TOKEN,
  PAGE2_TOKEN,
  NEW_PAGE2_TOKEN,
  'BAD-TOKEN-zzz',
];
// System-user tokens Meta currently accepts, and the Page token each one is handed per Page.
let liveSystemTokens = new Set([SYSTEM_TOKEN]);
const pageTokens: Record<string, Record<string, string | undefined>> = {
  [SYSTEM_TOKEN]: { p1: PAGE1_TOKEN, p2: PAGE2_TOKEN },
  [NEW_SYSTEM_TOKEN]: { p1: PAGE1_TOKEN, p2: NEW_PAGE2_TOKEN },
};

const READY = 'Ready to post';
const AUTH_MSG =
  'Meta no longer accepts our access key for this brand. Ask the Owner to reconnect.';
const PERMISSION_MSG =
  "Meta hasn't given us permission to post here yet. The Owner needs to add this account to our Business portfolio.";
const RATE_MSG = 'Meta is limiting requests right now. Try again in an hour.';
const NAME_MSG = "Connected, but Meta hasn't approved the display name yet.";
const KEY_MSG = "We can't read this brand's stored access key. Ask the Owner to reconnect.";
const NETWORK_MSG = "We couldn't reach Meta. Try again in a few minutes.";
const IMAGE_MSG = "We couldn't prepare the test image. Please try again in a moment.";
const RELINK_MSG =
  "We don't know which Facebook Page this Instagram account posts through. Ask the Owner to assign it again.";

const gErr = (code: number | undefined, kind: GraphError['kind'], status = 400) =>
  new GraphError('Meta said no', status, code, undefined, kind);

// ---- fake Graph: records every call, answers from a per-test script keyed by "METHOD path" ----
interface Call {
  method: 'GET' | 'POST' | 'DELETE';
  path: string;
  token: string;
  query?: Record<string, string>;
  body?: unknown;
}
type Answer = unknown | ((c: Call) => unknown);
const calls: Call[] = [];
let script: Record<string, Answer> = {};

const baseScript = (): Record<string, Answer> => ({
  'GET me': (c: Call) => {
    if (!liveSystemTokens.has(c.token)) throw gErr(190, 'auth', 401);
    return { id: 'u1', name: 'System User' };
  },
  // The live Page-token read the check makes with the system-user token.
  'GET p1': (c: Call) => pageRead('p1', c),
  'GET p2': (c: Call) => pageRead('p2', c),
  'GET me/accounts': {
    data: [
      {
        id: 'p1',
        name: 'Alpha Page',
        access_token: PAGE1_TOKEN,
        instagram_business_account: { id: 'ig1', username: 'alpha.ig' },
      },
      { id: 'p2', name: 'Beta Page', access_token: PAGE2_TOKEN },
    ],
  },
  'GET 123/owned_whatsapp_business_accounts': { data: [{ id: 'waba1' }] },
  'GET 123/client_whatsapp_business_accounts': { data: [{ id: 'waba1' }] },
  'GET waba1/phone_numbers': {
    data: [{ id: 'ph1', display_phone_number: '+91 98765 43210', verified_name: 'Alpha' }],
  },
  'POST p1/feed': { id: 'p1_777' },
  'DELETE p1_777': {},
  'POST p2/feed': { id: 'p2_888' },
  'DELETE p2_888': {},
  'POST ig1/media': { id: 'container1' },
  'GET ph1': {
    id: 'ph1',
    display_phone_number: '+91 98765 43210',
    verified_name: 'Alpha',
    quality_rating: 'GREEN',
    name_status: 'APPROVED',
  },
});

function pageRead(id: string, c: Call) {
  if (!liveSystemTokens.has(c.token)) throw gErr(190, 'auth', 401);
  if (c.query?.fields !== 'access_token') throw new Error(`unexpected fields ${c.query?.fields}`);
  const token = pageTokens[c.token]?.[id];
  return token ? { id, access_token: token } : { id };
}

function answer(c: Call): unknown {
  calls.push(c);
  const a = script[`${c.method} ${c.path}`];
  if (a === undefined) throw new Error(`fake graph: no script for ${c.method} ${c.path}`);
  const v = typeof a === 'function' ? (a as (c: Call) => unknown)(c) : a;
  if (v instanceof Error) throw v;
  return v;
}

const graph: GraphClient = {
  get: async <T>(path: string, token: string, query?: Record<string, string>) =>
    answer({ method: 'GET', path, token, query }) as T,
  post: async <T>(path: string, token: string, body: unknown) =>
    answer({ method: 'POST', path, token, body }) as T,
  del: async (path: string, token: string) => {
    answer({ method: 'DELETE', path, token });
  },
};

// ---- fake Storage ----
const puts: { key: string; size: number; contentType: string }[] = [];
const deletes: string[] = [];
let storageDown = false;
const storage: Storage = {
  putObject: async (key, body, contentType) => {
    if (storageDown) throw Object.assign(new Error('connect ECONNREFUSED'), { name: 'S3Error' });
    puts.push({ key, size: body.length, contentType });
  },
  getObject: async () => Buffer.alloc(0),
  presignGet: async (key, ttl) => `https://media.example.com/${key}?ttl=${ttl}`,
  deleteObject: async (key) => {
    deletes.push(key);
  },
};

let t: Awaited<ReturnType<typeof buildTestApp>>;
const lines: string[] = [];
const bodies: string[] = [];
const sids: Record<string, string> = {};
const wsIds: Record<string, string> = {};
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
  const res = await t.app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { email: `${key}@example.com`, password: 'pw-pw-pw-pw' },
    remoteAddress: `10.3.0.${ip++}`,
  });
  sids[key] = must(res.cookies.find((c) => c.name === 'sid')).value;
  return must(u).id;
}

async function call(who: string, method: 'GET' | 'POST' | 'PUT', url: string, payload?: object) {
  const res = await t.app.inject({ method, url, payload, cookies: { sid: must(sids[who]) } });
  bodies.push(res.body);
  return res;
}

const check = async (slug = 'alpha') => {
  const res = await call('owner', 'POST', `/api/workspaces/${slug}/accounts/check`);
  expect(res.statusCode).toBe(200);
  return AccountCheckResult.parse(res.json());
};
const msgs = (r: AccountCheckResult) =>
  Object.fromEntries(r.map((x) => [x.platform, x.message])) as Record<string, string>;

beforeAll(async () => {
  t = await buildTestApp({
    graph,
    storage,
    logger: true,
    logStream: { write: (c) => void lines.push(c) },
  });
  const ownerId = await mkUser('owner', true);
  const adminId = await mkUser('admin1');
  const creatorId = await mkUser('creator1');
  for (const [slug, name] of [
    ['alpha', 'Alpha & Co'],
    ['beta', 'Beta Ltd'],
    ['gamma', 'Gamma'],
    ['delta', 'Delta'],
  ] as const) {
    const [w] = await t.db.insert(schema.workspaces).values({ name, slug }).returning();
    wsIds[slug] = must(w).id;
  }
  await t.db.insert(schema.workspaceMembers).values([
    { workspaceId: must(wsIds.alpha), userId: adminId, role: 'admin' },
    { workspaceId: must(wsIds.alpha), userId: creatorId, role: 'creator' },
  ]);
  void ownerId;
});
afterAll(async () => {
  await t.teardown();
});
beforeEach(() => {
  script = baseScript();
  storageDown = false;
  calls.length = 0;
  puts.length = 0;
  deletes.length = 0;
});

describe('discoverAssets', () => {
  it('maps a Page with an Instagram account into two assets, plus WhatsApp numbers once', async () => {
    const assets = await discoverAssets(graph, SYSTEM_TOKEN, '123');
    // Discovery keeps no token: only whether the Page has one, and the Instagram account's Page.
    expect(assets).toEqual([
      { platform: 'facebook', externalId: 'p1', displayName: 'Alpha Page', pageAccess: true },
      {
        platform: 'instagram',
        externalId: 'ig1',
        displayName: 'alpha.ig',
        linkedPageId: 'p1',
        pageAccess: true,
      },
      { platform: 'facebook', externalId: 'p2', displayName: 'Beta Page', pageAccess: true },
      { platform: 'whatsapp', externalId: 'ph1', displayName: 'Alpha (+91 98765 43210)' },
    ]);
    expect(JSON.stringify(assets)).not.toContain(PAGE1_TOKEN);
    const pages = must(calls.find((c) => c.path === 'me/accounts'));
    expect(pages.query?.fields).toBe(
      'id,name,access_token,instagram_business_account{id,username}',
    );
    expect(calls.filter((c) => c.path === 'waba1/phone_numbers')).toHaveLength(1);
  });
});

describe('connecting Meta', () => {
  it('lists assets only after a connection exists', async () => {
    const res = await call('owner', 'GET', '/api/meta/assets');
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toEqual({ code: 'not_connected', message: 'Connect Meta first' });
  });

  it('is Owner only', async () => {
    const res = await call('admin1', 'PUT', '/api/meta/connection', {
      token: SYSTEM_TOKEN,
      label: 'Main',
    });
    expect(res.statusCode).toBe(403);
    expect((await call('admin1', 'GET', '/api/meta/assets')).statusCode).toBe(403);
  });

  it('rejects a token Meta does not accept, storing nothing', async () => {
    const res = await call('owner', 'PUT', '/api/meta/connection', {
      token: 'BAD-TOKEN-zzz',
      label: 'Main',
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toEqual({
      code: 'invalid_access_key',
      message: "That access key didn't work",
    });
    expect(await t.db.select().from(schema.metaConnections)).toHaveLength(0);
  });

  it('stores the token encrypted, and a reconnect updates the single row', async () => {
    const res = await call('owner', 'PUT', '/api/meta/connection', {
      token: SYSTEM_TOKEN,
      label: 'Main',
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ label: 'Main', connectedAt: expect.any(String) });
    const me = must(calls.find((c) => c.path === 'me'));
    expect(me.query?.fields).toBe('id,name');

    const again = await call('owner', 'PUT', '/api/meta/connection', {
      token: SYSTEM_TOKEN,
      label: 'Main system user',
    });
    expect(again.statusCode).toBe(200);
    const rows = await t.db.select().from(schema.metaConnections);
    expect(rows).toHaveLength(1);
    const row = must(rows[0]);
    expect(row.label).toBe('Main system user');
    expect(row.businessId).toBe('123');
    expect(row.tokenEnc).not.toContain(SYSTEM_TOKEN);
    expect(decryptToken(row.tokenEnc, KEY)).toBe(SYSTEM_TOKEN);
    const audits = await t.db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.action, 'meta.connect'));
    expect(audits).toHaveLength(2);
    expect(JSON.stringify(audits)).not.toContain(SYSTEM_TOKEN);
  });

  it('lists discovered assets without page tokens', async () => {
    const res = await call('owner', 'GET', '/api/meta/assets');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual([
      {
        platform: 'facebook',
        externalId: 'p1',
        displayName: 'Alpha Page',
        assignedWorkspace: null,
      },
      {
        platform: 'instagram',
        externalId: 'ig1',
        displayName: 'alpha.ig',
        assignedWorkspace: null,
      },
      { platform: 'facebook', externalId: 'p2', displayName: 'Beta Page', assignedWorkspace: null },
      {
        platform: 'whatsapp',
        externalId: 'ph1',
        displayName: 'Alpha (+91 98765 43210)',
        assignedWorkspace: null,
      },
    ]);
    expect(must(calls[0]).token).toBe(SYSTEM_TOKEN);
  });
});

describe('assigning accounts to a brand', () => {
  it('is Owner only', async () => {
    const res = await call('admin1', 'PUT', '/api/workspaces/alpha/accounts', {
      externalIds: ['p1'],
    });
    expect(res.statusCode).toBe(403);
  });

  it('rejects an id discovery does not know', async () => {
    const res = await call('owner', 'PUT', '/api/workspaces/alpha/accounts', {
      externalIds: ['p1', 'nope'],
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('unknown_account');
    expect(await t.db.select().from(schema.workspaceAccounts)).toHaveLength(0);
  });

  it('refuses a Page Meta gives us no Page access to, naming it', async () => {
    script['GET me/accounts'] = {
      data: [
        {
          id: 'p9',
          name: 'Locked Page',
          instagram_business_account: { id: 'ig9', username: 'locked.ig' },
        },
      ],
    };
    for (const id of ['p9', 'ig9']) {
      const res = await call('owner', 'PUT', '/api/workspaces/alpha/accounts', {
        externalIds: [id],
      });
      expect(res.statusCode).toBe(400);
      expect(res.json().error.code).toBe('no_page_access');
      expect(res.json().error.message).toMatch(/^Meta hasn't given us permission to post to /);
    }
    expect(await t.db.select().from(schema.workspaceAccounts)).toHaveLength(0);
  });

  it('stores the accounts with no token, and the Instagram account with its Page id', async () => {
    const res = await call('owner', 'PUT', '/api/workspaces/alpha/accounts', {
      externalIds: ['p1', 'ig1', 'ph1'],
    });
    expect(res.statusCode).toBe(200);
    const rows = await t.db
      .select()
      .from(schema.workspaceAccounts)
      .where(eq(schema.workspaceAccounts.workspaceId, must(wsIds.alpha)));
    const by = Object.fromEntries(rows.map((r) => [r.externalId, r]));
    expect(by.ig1?.linkedPageId).toBe('p1');
    expect(by.p1?.linkedPageId).toBeNull();
    expect(by.ph1?.linkedPageId).toBeNull();
    expect(Object.keys(must(by.p1))).not.toContain('pageTokenEnc');
    expect(JSON.stringify(rows)).not.toContain(PAGE1_TOKEN);
    expect(by.ig1?.platform).toBe('instagram');
    expect(by.ig1?.displayName).toBe('alpha.ig');
    expect(
      await t.db
        .select()
        .from(schema.auditLog)
        .where(eq(schema.auditLog.action, 'accounts.assign')),
    ).toHaveLength(1);

    const assets = (await call('owner', 'GET', '/api/meta/assets')).json() as {
      externalId: string;
      assignedWorkspace: unknown;
    }[];
    expect(assets.find((a) => a.externalId === 'p1')?.assignedWorkspace).toEqual({
      slug: 'alpha',
      name: 'Alpha & Co',
    });
    expect(assets.find((a) => a.externalId === 'p2')?.assignedWorkspace).toBeNull();
  });

  it('refuses an account another brand already holds', async () => {
    const res = await call('owner', 'PUT', '/api/workspaces/beta/accounts', {
      externalIds: ['p2', 'p1'],
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toEqual({
      code: 'account_taken',
      message: 'That account is already connected to Alpha & Co',
    });
    const beta = await t.db
      .select()
      .from(schema.workspaceAccounts)
      .where(eq(schema.workspaceAccounts.workspaceId, must(wsIds.beta)));
    expect(beta).toHaveLength(0);
  });

  it('replaces the brand assignment set', async () => {
    await call('owner', 'PUT', '/api/workspaces/alpha/accounts', { externalIds: ['p1'] });
    const ids = async () =>
      (
        await t.db
          .select()
          .from(schema.workspaceAccounts)
          .where(eq(schema.workspaceAccounts.workspaceId, must(wsIds.alpha)))
      )
        .map((r) => r.externalId)
        .sort();
    expect(await ids()).toEqual(['p1']);
    await call('owner', 'PUT', '/api/workspaces/alpha/accounts', {
      externalIds: ['p1', 'ig1', 'ph1'],
    });
    expect(await ids()).toEqual(['ig1', 'p1', 'ph1']);
  });

  it('lets a brand admin list accounts without tokens, but not a creator', async () => {
    const res = await call('admin1', 'GET', '/api/workspaces/alpha/accounts');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual(
      expect.arrayContaining([
        { platform: 'facebook', externalId: 'p1', displayName: 'Alpha Page' },
        { platform: 'instagram', externalId: 'ig1', displayName: 'alpha.ig' },
        { platform: 'whatsapp', externalId: 'ph1', displayName: 'Alpha (+91 98765 43210)' },
      ]),
    );
    expect(res.json()).toHaveLength(3);
    expect((await call('creator1', 'GET', '/api/workspaces/alpha/accounts')).statusCode).toBe(403);
  });
});

describe('the brand check', () => {
  it('reports Ready to post for all three platforms without publishing anything', async () => {
    const r = await check();
    expect(msgs(r)).toEqual({ facebook: READY, instagram: READY, whatsapp: READY });
    expect(r.every((x) => x.ok)).toBe(true);

    // The Page token is read live with the system-user key, once for the Page and its Instagram.
    const pageReads = calls.filter((c) => c.method === 'GET' && c.path === 'p1');
    expect(pageReads).toHaveLength(1);
    expect(must(pageReads[0]).token).toBe(SYSTEM_TOKEN);
    expect(must(pageReads[0]).query).toEqual({ fields: 'access_token' });
    const feed = must(calls.find((c) => c.method === 'POST' && c.path === 'p1/feed'));
    expect(feed.token).toBe(PAGE1_TOKEN);
    expect(feed.body).toEqual({ message: 'Connection check', published: false });
    const del = must(calls.find((c) => c.method === 'DELETE'));
    expect(del).toMatchObject({ path: 'p1_777', token: PAGE1_TOKEN });

    const media = must(calls.find((c) => c.path === 'ig1/media'));
    expect(media.token).toBe(PAGE1_TOKEN);
    const put = must(puts[0]);
    expect(put.key).toMatch(/^checks\/[0-9a-f-]{36}\.jpg$/);
    expect(put.contentType).toBe('image/jpeg');
    expect(put.size).toBeGreaterThan(1000);
    expect(media.body).toEqual({
      image_url: `https://media.example.com/${put.key}?ttl=600`,
      caption: 'Connection check',
    });
    expect(deletes).toEqual([put.key]);
    expect(calls.some((c) => c.path.includes('media_publish'))).toBe(false);

    const wa = must(calls.find((c) => c.path === 'ph1'));
    expect(wa.token).toBe(SYSTEM_TOKEN);
    expect(wa.query?.fields).toBe('display_phone_number,verified_name,quality_rating,name_status');

    const [conn] = await t.db.select().from(schema.metaConnections);
    expect(conn?.lastCheckOk).toBe(true);
    expect(conn?.lastCheckedAt).toBeInstanceOf(Date);
  });

  it('returns 200 with the auth message for every platform when Meta rejects the key (190)', async () => {
    const no = () => gErr(190, 'auth', 401);
    script['POST p1/feed'] = no();
    script['POST ig1/media'] = no();
    script['GET ph1'] = no();
    const r = await check();
    expect(msgs(r)).toEqual({ facebook: AUTH_MSG, instagram: AUTH_MSG, whatsapp: AUTH_MSG });
    expect(r.some((x) => x.ok)).toBe(false);
    expect(deletes).toHaveLength(1); // the uploaded check image is still removed
    const [conn] = await t.db.select().from(schema.metaConnections);
    expect(conn?.lastCheckOk).toBe(false);
  });

  it('always deletes the Facebook check post, even when other platforms fail', async () => {
    script['POST ig1/media'] = gErr(4, 'rate_limit');
    script['GET ph1'] = gErr(200, 'permission', 403);
    const r = await check();
    expect(msgs(r)).toEqual({ facebook: READY, instagram: RATE_MSG, whatsapp: PERMISSION_MSG });
    expect(calls.filter((c) => c.method === 'DELETE').map((c) => c.path)).toEqual(['p1_777']);
  });

  it('still deletes the Facebook post when the delete is the only thing that fails', async () => {
    script['DELETE p1_777'] = gErr(undefined, 'other', 500);
    const r = await check();
    expect(msgs(r).facebook).toBe(READY);
    expect(calls.filter((c) => c.method === 'DELETE')).toHaveLength(1);
  });

  it('flags a WhatsApp display name Meta has not approved', async () => {
    script['GET ph1'] = { id: 'ph1', name_status: 'PENDING_REVIEW' };
    const r = await check();
    expect(r.find((x) => x.platform === 'whatsapp')).toEqual({
      platform: 'whatsapp',
      ok: false,
      message: NAME_MSG,
    });
  });

  it('maps a network failure to a plain message', async () => {
    script['GET ph1'] = new GraphError('Could not reach Meta', 0, undefined, undefined, 'other');
    const r = await check();
    expect(msgs(r)).toEqual({ facebook: READY, instagram: READY, whatsapp: NETWORK_MSG });
  });

  it('blames the test image, not Meta, when the image cannot be stored', async () => {
    storageDown = true;
    const r = await check();
    expect(msgs(r)).toEqual({ facebook: READY, instagram: IMAGE_MSG, whatsapp: READY });
    expect(calls.some((c) => c.path === 'ig1/media')).toBe(false);
  });

  it('asks for a reconnect on every platform when the stored key cannot be read', async () => {
    const [conn] = await t.db.select().from(schema.metaConnections);
    const good = must(conn).tokenEnc;
    // As after a restore under another TOKEN_ENC_KEY.
    await t.db
      .update(schema.metaConnections)
      .set({ tokenEnc: encryptToken(SYSTEM_TOKEN, Buffer.alloc(32, 9).toString('base64')) });
    try {
      const r = await check();
      expect(msgs(r)).toEqual({ facebook: KEY_MSG, instagram: KEY_MSG, whatsapp: KEY_MSG });
      expect(calls).toHaveLength(0);
    } finally {
      await t.db.update(schema.metaConnections).set({ tokenEnc: good });
    }
  });

  it('returns an empty list for a brand with no accounts', async () => {
    expect(await check('beta')).toEqual([]);
  });

  it('is open to a brand admin but not a creator', async () => {
    expect((await call('admin1', 'POST', '/api/workspaces/alpha/accounts/check')).statusCode).toBe(
      200,
    );
    expect(
      (await call('creator1', 'POST', '/api/workspaces/alpha/accounts/check')).statusCode,
    ).toBe(403);
  });

  it('allows 10 checks per brand per hour', async () => {
    for (let i = 0; i < 10; i++) await check('gamma');
    const res = await call('owner', 'POST', '/api/workspaces/gamma/accounts/check');
    expect(res.statusCode).toBe(429);
    expect(res.json().error.code).toBe('rate_limited');
    // another brand has its own budget
    expect((await call('owner', 'POST', '/api/workspaces/beta/accounts/check')).statusCode).toBe(
      200,
    );
  });
});

describe('after a reconnect or a change on Meta', () => {
  const checkDelta = () => check('delta');

  it('tells the Owner how to fix a key Meta stopped accepting', async () => {
    script['GET me/accounts'] = gErr(190, 'auth', 401);
    const res = await call('owner', 'GET', '/api/meta/assets');
    expect(res.statusCode).toBe(502);
    expect(res.json().error).toEqual({
      code: 'meta_error',
      message: 'Meta no longer accepts our access key. Replace it under Connect Meta.',
    });
  });

  it('a reconnect with a new key fixes a revoked one: the check uses the new key', async () => {
    expect(
      (await call('owner', 'PUT', '/api/workspaces/delta/accounts', { externalIds: ['p2'] }))
        .statusCode,
    ).toBe(200);
    // Meta revokes the stored system-user key.
    liveSystemTokens = new Set([NEW_SYSTEM_TOKEN]);
    expect(msgs(await checkDelta())).toEqual({ facebook: AUTH_MSG });

    const res = await call('owner', 'PUT', '/api/meta/connection', {
      token: NEW_SYSTEM_TOKEN,
      label: 'Main',
    });
    expect(res.statusCode).toBe(200);
    calls.length = 0;
    expect(msgs(await checkDelta())).toEqual({ facebook: READY });
    const read = must(calls.find((c) => c.method === 'GET' && c.path === 'p2'));
    expect(read.token).toBe(NEW_SYSTEM_TOKEN);
    const feed = must(calls.find((c) => c.method === 'POST' && c.path === 'p2/feed'));
    expect(feed.token).toBe(NEW_PAGE2_TOKEN);
  });

  it('reports a Page that has lost its Page access as a permission problem, not a reconnect', async () => {
    pageTokens[NEW_SYSTEM_TOKEN] = { p1: PAGE1_TOKEN };
    try {
      const r = await checkDelta();
      expect(r).toEqual([{ platform: 'facebook', ok: false, message: PERMISSION_MSG }]);
      expect(calls.some((c) => c.path === 'p2/feed')).toBe(false);
    } finally {
      pageTokens[NEW_SYSTEM_TOKEN] = { p1: PAGE1_TOKEN, p2: NEW_PAGE2_TOKEN };
    }
  });

  it('asks for an Instagram account with no known Page to be assigned again', async () => {
    const [conn] = await t.db.select().from(schema.metaConnections);
    await t.db.insert(schema.workspaceAccounts).values({
      workspaceId: must(wsIds.delta),
      platform: 'instagram',
      externalId: 'ig-legacy',
      displayName: 'legacy.ig',
      connectionId: must(conn).id,
    });
    const r = await checkDelta();
    expect(msgs(r)).toEqual({ facebook: READY, instagram: RELINK_MSG });
  });
});

describe('secrets', () => {
  it('never puts a raw token in a response body or a log line', () => {
    expect(lines.length).toBeGreaterThan(0);
    const all = `${bodies.join('\n')}\n${lines.join('\n')}`;
    for (const s of SECRETS) expect(all).not.toContain(s);
  });
});
