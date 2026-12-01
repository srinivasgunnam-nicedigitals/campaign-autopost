import { schema } from '@cap/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../src/auth/password.js';
import type { GraphClient } from '../src/deps.js';
import { GraphError } from '../src/meta/graph.js';
import { buildTestApp } from './helpers/app.js';

function must<T>(v: T | undefined | null): T {
  if (v === undefined || v === null) throw new Error('expected a value');
  return v;
}

const SYSTEM_TOKEN = 'STATUS-SYSTEM-TOKEN-9f8e7d';

// Only `me` is called: by the connect route, to validate the key.
const graph: GraphClient = {
  get: async <T>(path: string, token: string) => {
    if (path === 'me' && token === SYSTEM_TOKEN) return { id: 'u1', name: 'System' } as T;
    throw new GraphError('Meta said no', 401, 190, undefined, 'auth');
  },
  post: async () => {
    throw new Error('unexpected post');
  },
  del: async () => {
    throw new Error('unexpected delete');
  },
};

let t: Awaited<ReturnType<typeof buildTestApp>>;
const sids: Record<string, string> = {};
const lines: string[] = [];
let ip = 10;

async function mkUser(key: string, isOwner = false) {
  await t.db.insert(schema.users).values({
    email: `${key}@example.com`,
    name: key,
    passwordHash: await hashPassword('pw-pw-pw-pw'),
    isOwner,
  });
  const res = await t.app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { email: `${key}@example.com`, password: 'pw-pw-pw-pw' },
    remoteAddress: `10.4.0.${ip++}`,
  });
  sids[key] = must(res.cookies.find((c) => c.name === 'sid')).value;
}

const status = (who: string) =>
  t.app.inject({ method: 'GET', url: '/api/meta/connection', cookies: { sid: must(sids[who]) } });

beforeAll(async () => {
  t = await buildTestApp({
    graph,
    logger: true,
    logStream: { write: (c) => void lines.push(c) },
  });
  await mkUser('owner', true);
  await mkUser('admin1');
  const [w] = await t.db
    .insert(schema.workspaces)
    .values({ name: 'Alpha', slug: 'alpha' })
    .returning();
  const admin = must(
    (await t.db.select().from(schema.users)).find((u) => u.email === 'admin1@example.com'),
  );
  await t.db
    .insert(schema.workspaceMembers)
    .values({ workspaceId: must(w).id, userId: admin.id, role: 'admin' });
});
afterAll(async () => {
  await t.teardown();
});

describe('GET /meta/connection', () => {
  it('needs a login', async () => {
    const res = await t.app.inject({ method: 'GET', url: '/api/meta/connection' });
    expect(res.statusCode).toBe(401);
  });

  it('is Owner only, with the same 403 as the other Owner-only meta routes', async () => {
    const res = await status('admin1');
    expect(res.statusCode).toBe(403);
    const assets = await t.app.inject({
      method: 'GET',
      url: '/api/meta/assets',
      cookies: { sid: must(sids.admin1) },
    });
    expect(res.json()).toEqual(assets.json());
  });

  it('says not connected before the Owner connects', async () => {
    const res = await status('owner');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ connected: false });
  });

  it('reports the label and when the current key was saved, never the key', async () => {
    const put = await t.app.inject({
      method: 'PUT',
      url: '/api/meta/connection',
      cookies: { sid: must(sids.owner) },
      payload: { token: SYSTEM_TOKEN, label: 'Main system user' },
    });
    expect(put.statusCode).toBe(200);

    const res = await status('owner');
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body).toEqual({
      connected: true,
      label: 'Main system user',
      connectedAt: expect.any(String),
    });
    // The saved time is the key's own save, not just "some time".
    const saved = new Date(put.json().connectedAt).getTime();
    expect(Math.abs(new Date(body.connectedAt).getTime() - saved)).toBeLessThan(60_000);

    // No token material in any form: raw, encrypted, or a fragment of either.
    const [row] = await t.db.select().from(schema.metaConnections);
    expect(res.body).not.toContain(SYSTEM_TOKEN);
    expect(res.body).not.toContain(SYSTEM_TOKEN.slice(-6));
    expect(res.body).not.toContain(must(row).tokenEnc);
    expect(Object.keys(body).sort()).toEqual(['connected', 'connectedAt', 'label']);
  });

  it('moves connectedAt forward when the key is replaced', async () => {
    const before = (await status('owner')).json().connectedAt as string;
    await new Promise((r) => setTimeout(r, 20));
    await t.app.inject({
      method: 'PUT',
      url: '/api/meta/connection',
      cookies: { sid: must(sids.owner) },
      payload: { token: SYSTEM_TOKEN, label: 'Replacement' },
    });
    const after = (await status('owner')).json();
    expect(after.label).toBe('Replacement');
    expect(new Date(after.connectedAt).getTime()).toBeGreaterThan(new Date(before).getTime());
  });

  it('never logs the key', () => {
    expect(lines.join('\n')).not.toContain(SYSTEM_TOKEN);
  });
});
