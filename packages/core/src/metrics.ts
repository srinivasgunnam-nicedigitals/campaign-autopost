import { and, asc, type Db, eq, gt, isNotNull, isNull, lt, or, schema, sql } from '@cap/db';
import { METRICS, type PostMetrics, type PostPlatform } from '@cap/shared';
import { brandAccountToken } from './account-token.js';
import { type GraphClient, GraphError } from './graph.js';

export interface MetricsDeps {
  db: Db;
  graph: GraphClient;
  encKey: string;
  now?: () => Date;
  log?: (obj: Record<string, unknown>) => void;
}

interface Read {
  metrics: PostMetrics;
  permalink: string | null;
}

const num = (v: unknown): number | null => (typeof v === 'number' ? v : null);

/** Insights as name → number. Meta refusing them (renamed metric, missing permission) is null. */
async function insights(
  graph: GraphClient,
  id: string,
  token: string,
  metrics: readonly string[],
): Promise<Record<string, number> | null> {
  try {
    const res = await graph.get<{ data?: { name: string; values?: { value?: unknown }[] }[] }>(
      `${id}/insights`,
      token,
      { metric: metrics.join(',') },
    );
    const out: Record<string, number> = {};
    for (const row of res.data ?? []) {
      const value = num(row.values?.[0]?.value);
      if (value !== null) out[row.name] = value;
    }
    return out;
  } catch (err) {
    // A dead key or rate limit is worth stopping for; anything else only loses these numbers.
    if (err instanceof GraphError && (err.kind === 'auth' || err.kind === 'rate_limit')) throw err;
    return null;
  }
}

export async function readFacebookMetrics(
  graph: GraphClient,
  postId: string,
  token: string,
): Promise<Read> {
  const post = await graph.get<{
    permalink_url?: string;
    shares?: { count?: number };
    reactions?: { summary?: { total_count?: number } };
    comments?: { summary?: { total_count?: number } };
  }>(postId, token, {
    fields:
      'permalink_url,shares,reactions.summary(total_count).limit(0),comments.summary(total_count).limit(0)',
  });
  const [reach, clicks] = METRICS.facebookInsights;
  const more = await insights(graph, postId, token, METRICS.facebookInsights);
  return {
    permalink: post.permalink_url ?? null,
    metrics: {
      reach: more?.[reach] ?? null,
      likes: num(post.reactions?.summary?.total_count),
      comments: num(post.comments?.summary?.total_count),
      // Meta leaves `shares` out entirely when nobody has shared.
      shares: num(post.shares?.count) ?? 0,
      saves: null,
      clicks: more?.[clicks] ?? null,
    },
  };
}

export async function readInstagramMetrics(
  graph: GraphClient,
  mediaId: string,
  token: string,
): Promise<Read> {
  const media = await graph.get<{
    permalink?: string;
    like_count?: number;
    comments_count?: number;
  }>(mediaId, token, { fields: 'permalink,like_count,comments_count' });
  const [reach, saves, shares] = METRICS.instagramInsights;
  const more = await insights(graph, mediaId, token, METRICS.instagramInsights);
  return {
    permalink: media.permalink ?? null,
    metrics: {
      reach: more?.[reach] ?? null,
      likes: num(media.like_count),
      comments: num(media.comments_count),
      shares: more?.[shares] ?? null,
      saves: more?.[saves] ?? null,
      clicks: null,
    },
  };
}

/**
 * Reads Meta's numbers for published posts whose numbers are missing or old, a few at a time.
 * A platform that fails is still marked as tried, so one bad post never blocks the rest; it is
 * tried again on the next round. Returns how many platforms got numbers.
 */
export async function refreshMetrics(deps: MetricsDeps): Promise<number> {
  const now = (deps.now ?? (() => new Date()))();
  const stale = new Date(now.getTime() - METRICS.refreshEveryHours * 3600_000);
  const since = new Date(now.getTime() - METRICS.forDays * 24 * 3600_000);
  const due = await deps.db
    .select({
      id: schema.postTargets.id,
      platform: schema.postTargets.platform,
      externalId: schema.postTargets.externalId,
      workspaceId: schema.posts.workspaceId,
    })
    .from(schema.postTargets)
    .innerJoin(schema.posts, eq(schema.posts.id, schema.postTargets.postId))
    .innerJoin(schema.workspaces, eq(schema.workspaces.id, schema.posts.workspaceId))
    .where(
      and(
        eq(schema.postTargets.status, 'published'),
        isNotNull(schema.postTargets.externalId),
        gt(schema.postTargets.publishedAt, since),
        or(isNull(schema.postTargets.metricsAt), lt(schema.postTargets.metricsAt, stale)),
        isNull(schema.workspaces.archivedAt),
      ),
    )
    .orderBy(sql`${schema.postTargets.metricsAt} asc nulls first`, asc(schema.postTargets.id))
    .limit(METRICS.perCheck);

  let done = 0;
  for (const target of due) {
    const platform = target.platform as PostPlatform;
    let read: Read | null = null;
    try {
      const found = await brandAccountToken(deps, target.workspaceId, platform);
      if (found.ok) {
        const reader = platform === 'instagram' ? readInstagramMetrics : readFacebookMetrics;
        read = await reader(deps.graph, target.externalId as string, found.token);
      }
    } catch (err) {
      deps.log?.({
        msg: 'metrics read failed',
        platform,
        kind: err instanceof GraphError ? err.kind : 'other',
      });
      // With the key dead or Meta asking us to slow down, the rest would fail the same way.
      if (err instanceof GraphError && (err.kind === 'auth' || err.kind === 'rate_limit')) {
        await markTried(deps.db, target.id, now);
        break;
      }
    }
    if (read) {
      await deps.db
        .update(schema.postTargets)
        .set({ metrics: read.metrics, permalink: read.permalink, metricsAt: now })
        .where(eq(schema.postTargets.id, target.id));
      done += 1;
    } else {
      await markTried(deps.db, target.id, now);
    }
  }
  return done;
}

const markTried = (db: Db, id: string, now: Date) =>
  db.update(schema.postTargets).set({ metricsAt: now }).where(eq(schema.postTargets.id, id));
