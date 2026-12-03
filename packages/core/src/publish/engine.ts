import { and, asc, type Db, eq, lt, lte, schema, sql } from '@cap/db';
import { composeCaption, formatDateTime, type PostPlatform, PUBLISH } from '@cap/shared';
import { type GraphClient, GraphError } from '../graph.js';
import { fetchPageToken } from '../page-token.js';
import type { Storage } from '../storage.js';
import { decryptToken, TokenKeyError } from '../tokens.js';
import { PermanentPublishError, UncertainPublishError } from './common.js';
import { publishFacebook } from './facebook.js';
import { publishInstagram } from './instagram.js';

export interface PostAlert {
  workspaceId: string;
  postId: string;
  subject: string;
  message: string;
}

export interface PublishDeps {
  db: Db;
  graph: GraphClient;
  storage: Pick<Storage, 'presignGet'>;
  encKey: string;
  alert: (alert: PostAlert) => Promise<void>;
  now?: () => Date;
  /** True once the worker is shutting down: a send not yet started waits for the next one. */
  stopping?: () => boolean;
  sleep?: (ms: number) => Promise<void>;
  log?: (obj: Record<string, unknown>) => void;
}

type Target = typeof schema.postTargets.$inferSelect;
type Post = typeof schema.posts.$inferSelect;

const NAME: Record<PostPlatform, string> = { instagram: 'Instagram', facebook: 'Facebook' };
const ACCOUNT: Record<PostPlatform, string> = {
  instagram: 'Instagram account',
  facebook: 'Facebook Page',
};
const UNCERTAIN =
  "We couldn't confirm whether this went out. Check the account before trying again.";
const REASONS = {
  auth: 'Meta no longer accepts our access key. The Owner needs to reconnect.',
  permission: "Meta hasn't given us permission to post to this account.",
  rate_limit: 'Meta is limiting requests right now.',
  other: "Meta didn't accept the post.",
} as const;
const URL_SECONDS = 3600;
const MINUTE = 60_000;
// One tick never runs forever; the rest are picked up by the next.
const BATCH = 20;

/** Takes the next due target under a row lock, so nothing else can edit or take it meanwhile. */
async function claim(db: Db, now: Date): Promise<{ target: Target; post: Post } | null> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(schema.postTargets)
      .innerJoin(schema.posts, eq(schema.posts.id, schema.postTargets.postId))
      .where(
        and(
          eq(schema.postTargets.status, 'pending'),
          lte(schema.postTargets.nextAttemptAt, now),
          eq(schema.posts.status, 'approved'),
          sql`not exists (select 1 from ${schema.workspaces} where ${schema.workspaces.id} = ${schema.posts.workspaceId} and ${schema.workspaces.archivedAt} is not null)`,
        ),
      )
      .orderBy(asc(schema.postTargets.nextAttemptAt))
      .limit(1)
      .for('update', { skipLocked: true });
    if (!row) return null;
    const [target] = await tx
      .update(schema.postTargets)
      .set({ status: 'publishing', claimedAt: now, attempts: row.post_targets.attempts + 1 })
      .where(eq(schema.postTargets.id, row.post_targets.id))
      .returning();
    return target ? { target, post: row.posts } : null;
  });
}

async function send(deps: PublishDeps, target: Target, post: Post): Promise<string> {
  const { db, graph } = deps;
  const platform = target.platform as PostPlatform;
  const [account] = await db
    .select()
    .from(schema.workspaceAccounts)
    .where(
      and(
        eq(schema.workspaceAccounts.workspaceId, post.workspaceId),
        eq(schema.workspaceAccounts.platform, platform),
      ),
    )
    .limit(1);
  if (!account) {
    throw new PermanentPublishError(`No ${ACCOUNT[platform]} is connected for this brand.`);
  }
  const [connection] = await db
    .select()
    .from(schema.metaConnections)
    .where(eq(schema.metaConnections.id, account.connectionId));
  const pageId = platform === 'instagram' ? account.linkedPageId : account.externalId;
  if (!connection || !pageId) {
    throw new PermanentPublishError('The Owner needs to assign this account again.');
  }
  const systemToken = decryptToken(connection.tokenEnc, deps.encKey);
  const token = await fetchPageToken(graph, pageId, systemToken);

  const [campaign] = post.campaignId
    ? await db.select().from(schema.campaigns).where(eq(schema.campaigns.id, post.campaignId))
    : [];
  const rows = await db
    .select()
    .from(schema.postMedia)
    .where(eq(schema.postMedia.postId, post.id))
    .orderBy(asc(schema.postMedia.position));
  const media = await Promise.all(
    rows.map(async (m) => ({
      kind: m.kind as 'image' | 'video',
      url: await deps.storage.presignGet(m.storageKey, URL_SECONDS),
    })),
  );

  const publish = platform === 'instagram' ? publishInstagram : publishFacebook;
  return publish({
    graph,
    accountId: account.externalId,
    token,
    media,
    altText: post.altText,
    caption: composeCaption({
      platform,
      caption: platform === 'instagram' ? post.instagramCaption : post.facebookCaption,
      hashtags: platform === 'instagram' ? post.hashtags : [],
      link: campaign?.link ?? '',
      campaignName: campaign?.name ?? '',
    }),
    sleep: deps.sleep ?? ((ms) => new Promise((done) => setTimeout(done, ms))),
    containerId: target.containerId,
    saveContainer: async (containerId) => {
      await db
        .update(schema.postTargets)
        .set({ containerId })
        .where(eq(schema.postTargets.id, target.id));
    },
  });
}

/** A post is finished once no platform is still waiting. */
async function settle(db: Db, postId: string, now: Date): Promise<void> {
  await db.transaction(async (tx) => {
    const [post] = await tx
      .select({ status: schema.posts.status })
      .from(schema.posts)
      .where(eq(schema.posts.id, postId))
      .for('update');
    if (post?.status !== 'approved') return;
    const targets = await tx
      .select({ status: schema.postTargets.status })
      .from(schema.postTargets)
      .where(eq(schema.postTargets.postId, postId));
    if (targets.some((t) => t.status === 'pending' || t.status === 'publishing')) return;
    const status = targets.every((t) => t.status === 'published') ? 'published' : 'failed';
    await tx
      .update(schema.posts)
      .set({ status, updatedAt: now })
      .where(eq(schema.posts.id, postId));
  });
}

// An alert that cannot be queued must not undo or repeat the publishing it reports on.
async function tell(deps: PublishDeps, alert: PostAlert): Promise<void> {
  await deps.alert(alert).catch((err: unknown) => {
    deps.log?.({
      msg: 'alert not queued',
      postId: alert.postId,
      error: err instanceof Error ? err.name : 'unknown',
    });
  });
}

const failureAlert = (post: Post, platform: string, reason: string): PostAlert => ({
  workspaceId: post.workspaceId,
  postId: post.id,
  subject: `A post did not go out on ${NAME[platform as PostPlatform]}`,
  message: reason,
});

function explain(err: unknown): { reason: string; retry: boolean } {
  if (err instanceof UncertainPublishError) return { reason: UNCERTAIN, retry: false };
  if (err instanceof PermanentPublishError) return { reason: err.message, retry: false };
  if (err instanceof TokenKeyError) {
    return {
      reason: "We can't read the stored Meta key. The Owner needs to reconnect.",
      retry: false,
    };
  }
  if (err instanceof GraphError) {
    return { reason: REASONS[err.kind], retry: err.kind !== 'auth' && err.kind !== 'permission' };
  }
  // Our own storage or database before anything was sent.
  return { reason: 'Something went wrong on our side.', retry: true };
}

async function publishOne(deps: PublishDeps, target: Target, post: Post, now: Date) {
  const platform = target.platform as PostPlatform;
  const late = post.scheduledAt && now.getTime() - post.scheduledAt.getTime();
  if (target.attempts === 1 && late && late > PUBLISH.lateAlertMinutes * MINUTE) {
    await tell(deps, {
      workspaceId: post.workspaceId,
      postId: post.id,
      subject: `A ${NAME[platform]} post is going out late`,
      message: `It was due ${formatDateTime(post.scheduledAt as Date)}. We are sending it now.`,
    });
  }
  const set = (values: Partial<Target>) =>
    deps.db.update(schema.postTargets).set(values).where(eq(schema.postTargets.id, target.id));

  let externalId: string;
  try {
    externalId = await send(deps, target, post);
  } catch (err) {
    const { reason, retry } = explain(err);
    const wait = PUBLISH.retryMinutes[target.attempts - 1];
    deps.log?.({
      msg: 'publish failed',
      postId: post.id,
      platform,
      attempt: target.attempts,
      kind: err instanceof GraphError ? err.kind : err instanceof Error ? err.name : 'unknown',
      code: err instanceof GraphError ? err.code : undefined,
    });
    if (retry && wait !== undefined) {
      await set({
        status: 'pending',
        error: reason,
        nextAttemptAt: new Date(now.getTime() + wait * MINUTE),
      });
      return;
    }
    await set({ status: 'failed', error: reason });
    await tell(deps, failureAlert(post, platform, reason));
    await settle(deps.db, post.id, now);
    return;
  }
  // If this write fails the target stays 'publishing' and is later reported, never resent.
  await set({ status: 'published', externalId, publishedAt: now, error: null });
  deps.log?.({ msg: 'published', postId: post.id, platform });
  await settle(deps.db, post.id, now);
}

/** Targets left 'publishing' by a stopped worker: we cannot know if they went out. */
async function failInterrupted(deps: PublishDeps, now: Date) {
  const stale = new Date(now.getTime() - PUBLISH.staleClaimMinutes * MINUTE);
  const rows = await deps.db
    .update(schema.postTargets)
    .set({ status: 'failed', error: UNCERTAIN })
    .where(
      and(eq(schema.postTargets.status, 'publishing'), lt(schema.postTargets.claimedAt, stale)),
    )
    .returning();
  for (const target of rows) {
    const [post] = await deps.db
      .select()
      .from(schema.posts)
      .where(eq(schema.posts.id, target.postId));
    if (!post) continue;
    await tell(deps, failureAlert(post, target.platform, UNCERTAIN));
    await settle(deps.db, post.id, now);
  }
}

/** Publishes everything that is due. Returns how many platform sends it attempted. */
export async function runDuePublishes(deps: PublishDeps): Promise<number> {
  const clock = deps.now ?? (() => new Date());
  await failInterrupted(deps, clock());
  let done = 0;
  while (done < BATCH && !deps.stopping?.()) {
    const now = clock();
    const next = await claim(deps.db, now);
    if (!next) break;
    await publishOne(deps, next.target, next.post, now);
    done += 1;
  }
  return done;
}
