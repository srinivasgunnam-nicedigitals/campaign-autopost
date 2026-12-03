import { eq, schema } from '@cap/db';
import { type TestDb, withTestDb } from '@cap/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type GraphClient, GraphError } from '../src/graph.js';
import { refreshMetrics } from '../src/metrics.js';
import { encryptToken } from '../src/tokens.js';
import { seedPost } from './seed.js';

const KEY = Buffer.alloc(32, 1).toString('base64');
const NOW = new Date('2026-12-10T12:00:00Z');
const HOUR = 3600_000;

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
beforeEach(async () => {
  await t.db.delete(schema.posts);
  calls = [];
});

let calls: string[] = [];
/** Meta stand-in: Page token, post fields and insights. `insightsFail` makes insights refuse. */
function graph(insightsFail = false): GraphClient {
  return {
    async get<T>(path: string, _token: string, query?: Record<string, string>) {
      calls.push(path);
      if (query?.fields === 'access_token') return { access_token: 'page' } as T;
      if (path.endsWith('/insights')) {
        if (insightsFail) throw new GraphError('no', 400, 100, undefined, 'other');
        const value = (name: string) => ({ name, values: [{ value: 40 }] });
        return { data: (query?.metric ?? '').split(',').map(value) } as T;
      }
      if (path.startsWith('fb')) {
        return {
          permalink_url: 'https://www.facebook.com/fb1',
          shares: { count: 2 },
          reactions: { summary: { total_count: 9 } },
          comments: { summary: { total_count: 3 } },
        } as T;
      }
      return { permalink: 'https://www.instagram.com/p/x', like_count: 12, comments_count: 4 } as T;
    },
    async post<T>() {
      return {} as T;
    },
    async del() {},
  };
}

async function published(publishedAt: Date, metricsAt: Date | null = null) {
  const seeded = await seedPost(t.db, { status: 'published', scheduledAt: publishedAt });
  await t.db.insert(schema.workspaceAccounts).values([
    {
      workspaceId: seeded.workspaceId,
      platform: 'facebook',
      externalId: `page-${seeded.postId}`,
      displayName: 'P',
      connectionId,
    },
    {
      workspaceId: seeded.workspaceId,
      platform: 'instagram',
      externalId: `ig-${seeded.postId}`,
      displayName: 'I',
      linkedPageId: `page-${seeded.postId}`,
      connectionId,
    },
  ]);
  await t.db.insert(schema.postTargets).values([
    {
      postId: seeded.postId,
      platform: 'facebook',
      status: 'published',
      externalId: 'fb1',
      nextAttemptAt: publishedAt,
      publishedAt,
      metricsAt,
    },
    {
      postId: seeded.postId,
      platform: 'instagram',
      status: 'published',
      externalId: 'ig1',
      nextAttemptAt: publishedAt,
      publishedAt,
      metricsAt,
    },
  ]);
  return seeded.postId;
}

const targetsOf = async (postId: string) =>
  Object.fromEntries(
    (await t.db.select().from(schema.postTargets).where(eq(schema.postTargets.postId, postId))).map(
      (r) => [r.platform, r],
    ),
  );
const deps = (g = graph()) => ({ db: t.db, graph: g, encKey: KEY, now: () => NOW, log: () => {} });

describe('refreshMetrics', () => {
  it('stores each platform’s numbers and link', async () => {
    const id = await published(new Date(NOW.getTime() - 2 * HOUR));
    expect(await refreshMetrics(deps())).toBe(2);
    const rows = await targetsOf(id);
    expect(rows.facebook?.metrics).toEqual({
      reach: 40,
      likes: 9,
      comments: 3,
      shares: 2,
      saves: null,
      clicks: 40,
    });
    expect(rows.facebook?.permalink).toBe('https://www.facebook.com/fb1');
    expect(rows.instagram?.metrics).toEqual({
      reach: 40,
      likes: 12,
      comments: 4,
      shares: 40,
      saves: 40,
      clicks: null,
    });
    expect(rows.instagram?.permalink).toBe('https://www.instagram.com/p/x');
    expect(rows.facebook?.metricsAt?.getTime()).toBe(NOW.getTime());
  });

  it('keeps the counts it can read when Meta refuses insights', async () => {
    const id = await published(new Date(NOW.getTime() - HOUR));
    await refreshMetrics(deps(graph(true)));
    const rows = await targetsOf(id);
    expect(rows.facebook?.metrics).toMatchObject({ reach: null, likes: 9, clicks: null });
    expect(rows.instagram?.metrics).toMatchObject({ reach: null, likes: 12, saves: null });
  });

  it('leaves fresh numbers and old posts alone', async () => {
    await published(new Date(NOW.getTime() - HOUR), new Date(NOW.getTime() - HOUR));
    await published(new Date(NOW.getTime() - 40 * 24 * HOUR));
    expect(await refreshMetrics(deps())).toBe(0);
    expect(calls).toEqual([]);
  });

  it('marks the attempt when Meta fails, so the next run moves on', async () => {
    const id = await published(new Date(NOW.getTime() - HOUR));
    const failing: GraphClient = {
      ...graph(),
      async get() {
        throw new GraphError('Could not reach Meta', 0, undefined, undefined, 'other');
      },
    };
    expect(await refreshMetrics(deps(failing))).toBe(0);
    const rows = await targetsOf(id);
    expect(rows.facebook?.metrics).toBeNull();
    expect(rows.facebook?.metricsAt?.getTime()).toBe(NOW.getTime());
  });
});
