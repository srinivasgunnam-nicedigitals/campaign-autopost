import { and, asc, type Db, desc, eq, inArray, schema } from '@cap/db';
import {
  type AiNotes,
  can,
  LIMITS,
  type PostDetail,
  type PostMetrics,
  type PostPlatform,
  type PostStatus,
  type PostSummary,
  type Role,
  sumMetrics,
  type TargetStatus,
} from '@cap/shared';
import type { Tx } from '../audit.js';
import type { Storage } from '../storage.js';
import type { WorkspaceRow } from '../workspaces/guard.js';

export type PostRow = typeof schema.posts.$inferSelect;
export type MediaRow = typeof schema.postMedia.$inferSelect;

/** An expected refusal: the route turns it into this status and sentence. */
export class PostError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export const missing = () => new PostError(404, 'not_found', "We couldn't find that.");

export interface Viewer {
  userId: string;
  isOwner: boolean;
  role: Role | null;
}

/** Approvers approve; a creator may approve only their own post, and only if the Owner allows it. */
export function mayApprove(viewer: Viewer, ws: WorkspaceRow, createdBy: string): boolean {
  if (can(viewer, 'post.approve')) return true;
  return ws.allowSelfApproval && viewer.role === 'creator' && createdBy === viewer.userId;
}

/** Locks the post for this transaction, so the publisher cannot pick it up halfway through. */
export async function lockPost(tx: Tx, workspaceId: string, postId: string): Promise<PostRow> {
  const [post] = await tx
    .select()
    .from(schema.posts)
    .where(and(eq(schema.posts.id, postId), eq(schema.posts.workspaceId, workspaceId)))
    .for('update');
  if (!post) throw missing();
  return post;
}

/** Refuses once any platform has the post, or is receiving it right now. */
export async function assertNotLive(tx: Tx, post: PostRow): Promise<void> {
  const live = await tx
    .select({ status: schema.postTargets.status })
    .from(schema.postTargets)
    .where(
      and(
        eq(schema.postTargets.postId, post.id),
        inArray(schema.postTargets.status, ['publishing', 'published']),
      ),
    );
  if (post.status === 'published' || live.length > 0) {
    throw new PostError(409, 'already_posted', 'This post is already going out or has gone out.');
  }
}

/** Takes a post off the schedule: it needs approving again before anything is published. */
export async function clearApproval(tx: Tx, postId: string): Promise<void> {
  await tx.delete(schema.postTargets).where(eq(schema.postTargets.postId, postId));
  await tx
    .update(schema.posts)
    .set({ approvedBy: null, approvedAt: null, scheduledAt: null })
    .where(eq(schema.posts.id, postId));
}

export function mediaFor(db: Db | Tx, postId: string): Promise<MediaRow[]> {
  return db
    .select()
    .from(schema.postMedia)
    .where(eq(schema.postMedia.postId, postId))
    .orderBy(asc(schema.postMedia.position), asc(schema.postMedia.createdAt));
}

/** Instagram and Facebook take one video, or up to ten photos; never a mix. */
export function assertCanAdd(existing: MediaRow[], kind: 'image' | 'video'): void {
  if (existing.length === 0) return;
  if (kind === 'video' || existing.some((m) => m.kind === 'video')) {
    throw new PostError(
      400,
      'media_mix',
      'A post can have one video, or photos, but not both. Remove what is there first.',
    );
  }
  if (existing.length >= LIMITS.carouselImages) {
    throw new PostError(400, 'media_full', `A post can have ${LIMITS.carouselImages} photos.`);
  }
}

/** What still has to be fixed before someone can approve this post. */
export function assertReady(post: PostRow, media: MediaRow[]): void {
  const problem = (message: string) => new PostError(400, 'not_ready', message);
  if (media.length === 0) throw problem('Add a photo or video first.');
  if (post.platforms.includes('instagram') && !post.instagramCaption.trim()) {
    throw problem('Write the Instagram caption first.');
  }
  if (post.platforms.includes('facebook') && !post.facebookCaption.trim()) {
    throw problem('Write the Facebook caption first.');
  }
}

const kindOf = (media: { kind: string }[]): PostSummary['mediaKind'] =>
  media.length === 0 ? null : media.length > 1 ? 'carousel' : (media[0]?.kind as 'image' | 'video');

interface Joined {
  post: PostRow;
  campaignName: string | null;
  authorName: string | null;
  authorEmail: string;
}

const joined = (db: Db) =>
  db
    .select({
      post: schema.posts,
      campaignName: schema.campaigns.name,
      authorName: schema.users.name,
      authorEmail: schema.users.email,
    })
    .from(schema.posts)
    .innerJoin(schema.users, eq(schema.users.id, schema.posts.createdBy))
    .leftJoin(schema.campaigns, eq(schema.campaigns.id, schema.posts.campaignId));

type TargetRow = typeof schema.postTargets.$inferSelect;

/** When the first platform had it, and every platform's numbers added together. */
function results(targets: TargetRow[]): Pick<PostSummary, 'publishedAt' | 'metrics'> {
  const times = targets
    .map((t) => t.publishedAt?.getTime())
    .filter((t): t is number => t !== undefined);
  return {
    publishedAt: times.length > 0 ? new Date(Math.min(...times)).toISOString() : null,
    metrics: sumMetrics(targets.map((t) => (t.metrics as PostMetrics | null) ?? null)),
  };
}

const toSummary = (r: Joined, media: { kind: string }[], targets: TargetRow[]): PostSummary => ({
  id: r.post.id,
  status: r.post.status as PostStatus,
  campaignName: r.campaignName,
  platforms: r.post.platforms as PostPlatform[],
  caption: r.post.instagramCaption || r.post.facebookCaption,
  scheduledAt: r.post.scheduledAt?.toISOString() ?? null,
  authorName: r.authorName ?? r.authorEmail,
  mediaKind: kindOf(media),
  sendBackNote: r.post.sendBackNote,
  ...results(targets),
});

export async function listPosts(db: Db, workspaceId: string): Promise<PostSummary[]> {
  const rows = await joined(db)
    .where(eq(schema.posts.workspaceId, workspaceId))
    .orderBy(desc(schema.posts.updatedAt))
    .limit(500);
  if (rows.length === 0) return [];
  const media = await db
    .select({ postId: schema.postMedia.postId, kind: schema.postMedia.kind })
    .from(schema.postMedia)
    .where(
      inArray(
        schema.postMedia.postId,
        rows.map((r) => r.post.id),
      ),
    );
  const targets = await db
    .select()
    .from(schema.postTargets)
    .where(
      inArray(
        schema.postTargets.postId,
        rows.map((r) => r.post.id),
      ),
    );
  return rows.map((r) =>
    toSummary(
      r,
      media.filter((m) => m.postId === r.post.id),
      targets.filter((t) => t.postId === r.post.id),
    ),
  );
}

const PREVIEW_SECONDS = 3600;

export async function postDetail(
  db: Db,
  storage: Storage,
  ws: WorkspaceRow,
  viewer: Viewer,
  postId: string,
  aiEnabled: boolean,
): Promise<PostDetail> {
  const [row] = await joined(db).where(
    and(eq(schema.posts.id, postId), eq(schema.posts.workspaceId, ws.id)),
  );
  if (!row) throw missing();
  const { post } = row;
  const media = await mediaFor(db, post.id);
  const targets = await db
    .select()
    .from(schema.postTargets)
    .where(eq(schema.postTargets.postId, post.id))
    .orderBy(asc(schema.postTargets.platform));
  return {
    ...toSummary(row, media, targets),
    campaignId: post.campaignId,
    note: post.note,
    instagramCaption: post.instagramCaption,
    facebookCaption: post.facebookCaption,
    hashtags: post.hashtags,
    altText: post.altText,
    coverText: post.coverText,
    aiStatus: post.aiStatus as PostDetail['aiStatus'],
    aiError: post.aiError,
    aiEnabled,
    ai: (post.ai as AiNotes | null) ?? null,
    media: await Promise.all(
      media.map(async (m) => ({
        id: m.id,
        kind: m.kind as 'image' | 'video',
        url: await storage.presignGet(m.storageKey, PREVIEW_SECONDS),
      })),
    ),
    targets: targets.map((t) => ({
      platform: t.platform as PostPlatform,
      status: t.status as TargetStatus,
      error: t.error,
      publishedAt: t.publishedAt?.toISOString() ?? null,
      permalink: t.permalink,
      metrics: (t.metrics as PostMetrics | null) ?? null,
      metricsAt: t.metricsAt?.toISOString() ?? null,
    })),
    canApprove: mayApprove(viewer, ws, post.createdBy),
    updatedAt: post.updatedAt.toISOString(),
  };
}
