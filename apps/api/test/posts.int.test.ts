import { and, eq, schema } from '@cap/db';
import type { PostDetail, PostSummary } from '@cap/shared';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../src/auth/password.js';
import { buildTestApp } from './helpers/app.js';

function must<T>(v: T | undefined | null): T {
  if (v === undefined || v === null) throw new Error('expected a value');
  return v;
}

let t: Awaited<ReturnType<typeof buildTestApp>>;
const sids: Record<string, string> = {};
const queued: string[] = [];
let alphaId = '';
let jpeg: Buffer;
let ip = 10;

async function mkUser(key: string, workspaceId: string, role: string) {
  const [u] = await t.db
    .insert(schema.users)
    .values({
      email: `${key}@example.com`,
      name: key,
      passwordHash: await hashPassword('pw-pw-pw-pw'),
    })
    .returning();
  await t.db.insert(schema.workspaceMembers).values({ workspaceId, userId: must(u).id, role });
  const res = await t.app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { email: `${key}@example.com`, password: 'pw-pw-pw-pw' },
    remoteAddress: `10.2.0.${ip++}`,
  });
  sids[key] = must(res.cookies.find((c) => c.name === 'sid')).value;
}

const call = (
  who: string,
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  url: string,
  payload?: object,
) =>
  t.app.inject({
    method,
    url: `/api/workspaces/${url}`,
    payload,
    cookies: { sid: must(sids[who]) },
  });

function upload(who: string, url: string, file: Buffer, filename: string, type: string) {
  const b = 'testboundary';
  const payload = Buffer.concat([
    Buffer.from(
      `--${b}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\n` +
        `Content-Type: ${type}\r\n\r\n`,
    ),
    file,
    Buffer.from(`\r\n--${b}--\r\n`),
  ]);
  return t.app.inject({
    method: 'POST',
    url: `/api/workspaces/${url}`,
    payload,
    headers: { 'content-type': `multipart/form-data; boundary=${b}` },
    cookies: { sid: must(sids[who]) },
  });
}

const tomorrow = () => new Date(Date.now() + 86_400_000).toISOString();

async function readyPost(author = 'creator'): Promise<PostDetail> {
  const created = await call(author, 'POST', 'alpha/posts', {
    campaignId: null,
    note: '',
    platforms: ['instagram', 'facebook'],
  });
  const id = (created.json() as PostDetail).id;
  await upload(author, `alpha/posts/${id}/media`, jpeg, 'a.jpg', 'image/jpeg');
  await call(author, 'PATCH', `alpha/posts/${id}`, {
    instagramCaption: 'Hi',
    facebookCaption: 'Hello',
  });
  await call(author, 'POST', `alpha/posts/${id}/submit`);
  return (await call(author, 'GET', `alpha/posts/${id}`)).json() as PostDetail;
}

const approve = (who: string, p: PostDetail) =>
  call(who, 'POST', `alpha/posts/${p.id}/approve`, {
    scheduledAt: tomorrow(),
    seenAt: p.updatedAt,
  });

const targets = (postId: string) =>
  t.db.select().from(schema.postTargets).where(eq(schema.postTargets.postId, postId));

beforeAll(async () => {
  t = await buildTestApp({
    aiQueue: {
      enqueue: async (id) => {
        queued.push(id);
      },
    },
  });
  const [a, b] = await t.db
    .insert(schema.workspaces)
    .values([
      { name: 'Alpha', slug: 'alpha' },
      { name: 'Beta', slug: 'beta' },
    ])
    .returning();
  alphaId = must(a).id;
  await mkUser('creator', alphaId, 'creator');
  await mkUser('approver', alphaId, 'approver');
  await mkUser('admin', alphaId, 'admin');
  await mkUser('outsider', must(b).id, 'admin');
  jpeg = await sharp({
    create: { width: 80, height: 80, channels: 3, background: '#2563eb' },
  })
    .jpeg()
    .toBuffer();
});
afterAll(async () => {
  await t.teardown();
});

describe('isolation', () => {
  it('hides another brand and refuses its ids', async () => {
    const p = await readyPost();
    expect((await call('outsider', 'GET', `alpha/posts/${p.id}`)).statusCode).toBe(404);
    expect((await call('outsider', 'GET', `beta/posts/${p.id}`)).statusCode).toBe(404);
    const campaign = await call('outsider', 'POST', 'beta/campaigns', {
      name: 'Theirs',
      goal: '',
      offer: '',
      audience: '',
      cta: '',
      link: '',
      hashtags: [],
    });
    const res = await call('creator', 'POST', 'alpha/posts', {
      campaignId: campaign.json().id,
      note: '',
      platforms: ['facebook'],
    });
    expect(res.statusCode).toBe(404);
  });
});

describe('uploads', () => {
  it('takes the type from the bytes, not the name', async () => {
    const created = await call('creator', 'POST', 'alpha/posts', {
      campaignId: null,
      note: '',
      platforms: ['facebook'],
    });
    const url = `alpha/posts/${created.json().id}/media`;
    const bad = await upload('creator', url, Buffer.from('<html>hi</html>'), 'a.jpg', 'image/jpeg');
    expect(bad.statusCode).toBe(400);
    const png = await sharp(jpeg).png().toBuffer();
    expect((await upload('creator', url, png, 'x.bin', 'text/plain')).statusCode).toBe(201);
  });
});

describe('approval', () => {
  it('does not let a creator approve unless the brand allows it for their own post', async () => {
    const p = await readyPost();
    expect((await approve('creator', p)).statusCode).toBe(403);
    await t.db
      .update(schema.workspaces)
      .set({ allowSelfApproval: true })
      .where(eq(schema.workspaces.id, alphaId));
    const theirs = await readyPost('admin');
    expect((await approve('creator', theirs)).statusCode).toBe(403);
    expect((await approve('creator', p)).statusCode).toBe(200);
    await t.db
      .update(schema.workspaces)
      .set({ allowSelfApproval: false })
      .where(eq(schema.workspaces.id, alphaId));
  });

  it('creates one target per platform and records who approved', async () => {
    const p = await readyPost();
    const res = await approve('approver', p);
    expect(res.json().status).toBe('approved');
    expect((await targets(p.id)).map((x) => x.platform).sort()).toEqual(['facebook', 'instagram']);
    const audit = await t.db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.targetId, p.id));
    expect(audit.map((a) => a.action)).toContain('post.approve');
  });

  it('refuses to approve a post that changed since it was read', async () => {
    const p = await readyPost();
    await new Promise((r) => setTimeout(r, 5));
    await call('creator', 'PATCH', `alpha/posts/${p.id}`, { facebookCaption: 'Different' });
    const res = await approve('approver', p);
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('post_changed');
  });

  it('refuses a past time', async () => {
    const p = await readyPost();
    const res = await call('approver', 'POST', `alpha/posts/${p.id}/approve`, {
      scheduledAt: new Date(Date.now() - 3_600_000).toISOString(),
      seenAt: p.updatedAt,
    });
    expect(res.statusCode).toBe(400);
  });

  it('sends an edited post back for approval and removes its schedule', async () => {
    const p = await readyPost();
    await approve('approver', p);
    const res = await call('creator', 'PATCH', `alpha/posts/${p.id}`, { facebookCaption: 'New' });
    expect(res.json().status).toBe('in_review');
    expect(await targets(p.id)).toHaveLength(0);
  });

  it('locks a post once any platform has it', async () => {
    const p = await readyPost();
    await approve('approver', p);
    await t.db
      .update(schema.postTargets)
      .set({ status: 'published' })
      .where(eq(schema.postTargets.postId, p.id));
    for (const res of [
      await call('admin', 'PATCH', `alpha/posts/${p.id}`, { facebookCaption: 'New' }),
      await call('admin', 'POST', `alpha/posts/${p.id}/unschedule`),
      await call('admin', 'DELETE', `alpha/posts/${p.id}`),
    ]) {
      expect(res.statusCode).toBe(409);
    }
  });

  it('will not submit a post with no media', async () => {
    const created = await call('creator', 'POST', 'alpha/posts', {
      campaignId: null,
      note: '',
      platforms: ['instagram'],
    });
    const res = await call('creator', 'POST', `alpha/posts/${created.json().id}/submit`);
    expect(res.statusCode).toBe(400);
  });
});

describe('AI drafts', () => {
  it('queues a draft once media is there', async () => {
    const p = await readyPost();
    const res = await call('creator', 'POST', `alpha/posts/${p.id}/draft`);
    expect(res.json().aiStatus).toBe('pending');
    expect(queued).toContain(p.id);
  });
});

describe('results', () => {
  it('lists when a post went out and its numbers added across platforms', async () => {
    const p = await readyPost();
    await approve('approver', p);
    const at = new Date('2026-12-01T06:30:00Z');
    const numbers = (reach: number, likes: number) => ({
      reach,
      likes,
      comments: 1,
      shares: null,
      saves: null,
      clicks: null,
    });
    for (const [platform, reach, likes] of [
      ['instagram', 100, 10],
      ['facebook', 50, 4],
    ] as const) {
      await t.db
        .update(schema.postTargets)
        .set({
          status: 'published',
          publishedAt: at,
          metrics: numbers(reach, likes),
          metricsAt: at,
          permalink: `https://example.com/${platform}`,
        })
        .where(and(eq(schema.postTargets.postId, p.id), eq(schema.postTargets.platform, platform)));
    }
    const list = (await call('creator', 'GET', 'alpha/posts')).json() as PostSummary[];
    const row = must(list.find((x) => x.id === p.id));
    expect(row.publishedAt).toBe(at.toISOString());
    expect(row.metrics).toEqual({
      reach: 150,
      likes: 14,
      comments: 2,
      shares: null,
      saves: null,
      clicks: null,
    });
    const detail = (await call('creator', 'GET', `alpha/posts/${p.id}`)).json() as PostDetail;
    const ig = must(detail.targets.find((x) => x.platform === 'instagram'));
    expect(ig).toMatchObject({
      publishedAt: at.toISOString(),
      metricsAt: at.toISOString(),
      permalink: 'https://example.com/instagram',
      metrics: numbers(100, 10),
    });
  });

  it('has no numbers for a post that has not gone out', async () => {
    const p = await readyPost();
    const list = (await call('creator', 'GET', 'alpha/posts')).json() as PostSummary[];
    expect(must(list.find((x) => x.id === p.id))).toMatchObject({
      publishedAt: null,
      metrics: null,
    });
  });
});
