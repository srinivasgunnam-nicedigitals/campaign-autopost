import { eq, schema } from '@cap/db';
import { type TestDb, withTestDb } from '@cap/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { GraphError } from '../src/graph.js';
import { type PublishDeps, runDuePublishes } from '../src/publish/engine.js';
import { encryptToken } from '../src/tokens.js';
import { seedPost } from './seed.js';

const KEY = Buffer.alloc(32, 1).toString('base64');
const NOW = new Date('2026-12-10T12:00:00Z');

let t: TestDb;
let connectionId = '';
beforeAll(async () => {
  t = await withTestDb();
  const [c] = await t.db
    .insert(schema.metaConnections)
    .values({ businessId: 'b', label: 'l', tokenEnc: encryptToken('system', KEY) })
    .returning();
  connectionId = c?.id ?? '';
});
afterAll(async () => {
  await t.teardown();
});

let sent: string[] = [];
let alerts: string[] = [];
// Each test works on its own posts; older ones are cleared so they are not picked up again.
beforeEach(async () => {
  sent = [];
  alerts = [];
  await t.db.delete(schema.posts);
});

const rejected = () => new GraphError('no', 400, 1, undefined, 'other');
const unknown = () => new GraphError('Could not reach Meta', 0, undefined, undefined, 'other');

/** A Meta stand-in. `fail` throws when a call's path ends with the given text. */
function deps(fail: Record<string, () => Error> = {}, now = NOW): PublishDeps {
  const maybeFail = (path: string) => {
    for (const [end, make] of Object.entries(fail)) if (path.endsWith(end)) throw make();
  };
  return {
    db: t.db,
    graph: {
      async get<T>(_path: string, _token: string, query?: Record<string, string>) {
        if (query?.fields === 'access_token') return { access_token: 'page' } as T;
        return { status_code: 'FINISHED' } as T;
      },
      async post<T>(path: string) {
        maybeFail(path);
        sent.push(path.replace(/^ig\d+/, 'ig').replace(/^page\d+/, 'page'));
        return { id: `id-${sent.length}` } as T;
      },
      async del() {},
    },
    storage: { presignGet: async (k: string) => `https://media.example.com/${k}` },
    encKey: KEY,
    now: () => now,
    sleep: async () => {},
    alert: async (a) => {
      alerts.push(a.subject);
    },
  };
}

let n = 0;
async function scheduled(at = NOW, media: ('image' | 'video')[] = ['image']) {
  n += 1;
  const seeded = await seedPost(
    t.db,
    {
      status: 'approved',
      scheduledAt: at,
      instagramCaption: 'Hi',
      facebookCaption: 'Hello',
    },
    media,
  );
  await t.db.insert(schema.workspaceAccounts).values([
    {
      workspaceId: seeded.workspaceId,
      platform: 'facebook',
      externalId: `page${n}`,
      displayName: 'P',
      connectionId,
    },
    {
      workspaceId: seeded.workspaceId,
      platform: 'instagram',
      externalId: `ig${n}`,
      displayName: 'I',
      linkedPageId: `page${n}`,
      connectionId,
    },
  ]);
  await t.db.insert(schema.postTargets).values(
    ['instagram', 'facebook'].map((platform) => ({
      postId: seeded.postId,
      platform,
      nextAttemptAt: at,
    })),
  );
  return seeded;
}

const post = async (id: string) =>
  (await t.db.select().from(schema.posts).where(eq(schema.posts.id, id)))[0];
const target = async (postId: string, platform: string) => {
  const rows = await t.db
    .select()
    .from(schema.postTargets)
    .where(eq(schema.postTargets.postId, postId));
  const row = rows.find((r) => r.platform === platform);
  if (!row) throw new Error('no target');
  return row;
};
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
const count = (path: string) => sent.filter((p) => p === path).length;

describe('runDuePublishes', () => {
  it('publishes each platform exactly once', async () => {
    const { postId } = await scheduled();
    expect(await runDuePublishes(deps())).toBe(2);
    await runDuePublishes(deps());
    expect(count('page/photos')).toBe(1);
    expect(count('ig/media_publish')).toBe(1);
    expect((await post(postId))?.status).toBe('published');
    expect(alerts).toEqual([]);
  });

  it('leaves a post that is not yet due, or no longer approved', async () => {
    await scheduled(later(10));
    const { postId } = await scheduled();
    await t.db.update(schema.posts).set({ status: 'in_review' }).where(eq(schema.posts.id, postId));
    expect(await runDuePublishes(deps())).toBe(0);
    expect(sent).toEqual([]);
  });

  it('publishes nothing for an archived brand', async () => {
    const { workspaceId } = await scheduled();
    await t.db
      .update(schema.workspaces)
      .set({ archivedAt: NOW })
      .where(eq(schema.workspaces.id, workspaceId));
    expect(await runDuePublishes(deps())).toBe(0);
    expect(sent).toEqual([]);
  });

  it('takes no new send once the worker is stopping', async () => {
    await scheduled();
    expect(await runDuePublishes({ ...deps(), stopping: () => true })).toBe(0);
    expect(sent).toEqual([]);
  });

  it('publishes a carousel as one post per platform', async () => {
    await scheduled(NOW, ['image', 'image']);
    await runDuePublishes(deps());
    expect(count('page/feed')).toBe(1);
    expect(count('ig/media')).toBe(3);
    expect(count('ig/media_publish')).toBe(1);
  });

  it('never retries when it cannot tell whether the post went out', async () => {
    const { postId } = await scheduled();
    await runDuePublishes(deps({ '/photos': unknown }));
    await runDuePublishes(deps({}, later(60)));
    const fb = await target(postId, 'facebook');
    expect(fb.status).toBe('failed');
    expect(fb.error).toContain("couldn't confirm");
    expect(count('page/photos')).toBe(0);
    expect(alerts).toHaveLength(1);
  });

  it('does not resend the platform that worked while the other retries', async () => {
    const { postId } = await scheduled();
    await runDuePublishes(deps({ '/photos': rejected }));
    expect((await target(postId, 'facebook')).status).toBe('pending');
    expect((await post(postId))?.status).toBe('approved');
    await runDuePublishes(deps({}, later(2)));
    expect(count('ig/media_publish')).toBe(1);
    expect(count('page/photos')).toBe(1);
    expect((await post(postId))?.status).toBe('published');
  });

  it('gives up after four attempts and alerts the team', async () => {
    const { postId } = await scheduled();
    for (const minutes of [0, 2, 8, 24, 60]) {
      await runDuePublishes(deps({ '/photos': rejected }, later(minutes)));
    }
    const fb = await target(postId, 'facebook');
    expect(fb.attempts).toBe(4);
    expect(fb.status).toBe('failed');
    expect((await post(postId))?.status).toBe('failed');
    expect(alerts.filter((a) => a.includes('did not go out'))).toHaveLength(1);
  });

  it('marks an interrupted publish as failed instead of sending it again', async () => {
    const { postId } = await scheduled();
    await t.db
      .update(schema.postTargets)
      .set({ status: 'publishing', claimedAt: later(-45) })
      .where(eq(schema.postTargets.postId, postId));
    await runDuePublishes(deps());
    expect(sent).toEqual([]);
    expect((await post(postId))?.status).toBe('failed');
    expect(alerts.length).toBeGreaterThan(0);
  });

  it('still publishes a missed post, and says it is late', async () => {
    const { postId } = await scheduled(later(-60));
    await runDuePublishes(deps());
    expect((await post(postId))?.status).toBe('published');
    expect(alerts.filter((a) => a.includes('late'))).not.toHaveLength(0);
  });

  it('fails at once, with a plain reason, when no account is connected', async () => {
    const { postId, workspaceId } = await scheduled();
    await t.db
      .delete(schema.workspaceAccounts)
      .where(eq(schema.workspaceAccounts.workspaceId, workspaceId));
    await runDuePublishes(deps());
    expect((await target(postId, 'facebook')).error).toContain('No Facebook Page is connected');
    expect(sent).toEqual([]);
  });
});
