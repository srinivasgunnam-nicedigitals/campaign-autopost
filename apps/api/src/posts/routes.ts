import { randomUUID } from 'node:crypto';
import { and, eq, inArray, schema } from '@cap/db';
import {
  CreatePostBody,
  can,
  LIMITS,
  ScheduleBody,
  SendBackBody,
  UpdatePostBody,
} from '@cap/shared';
import multipart from '@fastify/multipart';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { recordAudit, type Tx } from '../audit.js';
import { requireWorkspace, type WorkspaceRow } from '../workspaces/guard.js';
import { MediaError, prepareMedia } from './media.js';
import {
  assertCanAdd,
  assertNotLive,
  assertReady,
  clearApproval,
  listPosts,
  lockPost,
  mayApprove,
  mediaFor,
  missing,
  PostError,
  type PostRow,
  postDetail,
  type Viewer,
} from './service.js';

const Params = z.object({ slug: z.string() });
const PostParams = Params.extend({ id: z.uuid() });
const MediaParams = PostParams.extend({ mediaId: z.uuid() });
const ApproveBody = ScheduleBody.extend({ seenAt: z.iso.datetime() });

const noPermission = () => new PostError(403, 'forbidden', "You don't have permission to do that");

export async function postRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const audit = () => app.deps.audit ?? recordAudit;
  const now = () => (app.deps.now ?? (() => new Date()))();

  await app.register(multipart, {
    limits: { files: 1, fields: 0, fileSize: LIMITS.videoBytes },
  });

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof PostError) {
      return reply.status(err.status).send({ error: { code: err.code, message: err.message } });
    }
    if (err instanceof MediaError) {
      return reply.status(400).send({ error: { code: 'bad_media', message: err.message } });
    }
    if ((err as { code?: string }).code === 'FST_REQ_FILE_TOO_LARGE') {
      return reply
        .status(413)
        .send({ error: { code: 'bad_media', message: 'That file is too large to upload.' } });
    }
    // Everything else keeps the app-wide handling.
    throw err;
  });

  const ctx = (req: FastifyRequest) => {
    const user = req.user as NonNullable<FastifyRequest['user']>;
    const ws = req.workspace as WorkspaceRow;
    const viewer: Viewer = { userId: user.id, isOwner: user.isOwner, role: req.role };
    return { ws, viewer };
  };
  const member = [app.requireUser, requireWorkspace()];
  const creator = [app.requireUser, requireWorkspace('post.create')];
  const scheduler = [app.requireUser, requireWorkspace('post.schedule')];

  const detail = (req: FastifyRequest, postId: string) => {
    const { ws, viewer } = ctx(req);
    return postDetail(app.db, app.deps.storage, ws, viewer, postId, app.deps.aiQueue !== undefined);
  };

  const note = (tx: Tx, req: FastifyRequest, postId: string, action: string, extra?: object) => {
    const { ws, viewer } = ctx(req);
    return audit()(tx, {
      actorId: viewer.userId,
      workspaceId: ws.id,
      action,
      targetType: 'post',
      targetId: postId,
      detail: extra as Record<string, unknown> | undefined,
    });
  };

  /** A change to what would be published: approval is lost and any AI draft in flight is ignored. */
  async function contentChanged(tx: Tx, req: FastifyRequest, post: PostRow, set: object) {
    const wasApproved = post.status === 'approved' || post.status === 'failed';
    if (wasApproved) {
      await clearApproval(tx, post.id);
      await note(tx, req, post.id, 'post.approval_cleared');
    }
    await tx
      .update(schema.posts)
      .set({
        aiStatus: post.aiStatus === 'pending' ? 'idle' : post.aiStatus,
        ...set,
        status: wasApproved ? 'in_review' : post.status,
        updatedAt: now(),
      })
      .where(eq(schema.posts.id, post.id));
  }

  async function assertCampaign(workspaceId: string, campaignId: string | null | undefined) {
    if (!campaignId) return;
    const [found] = await app.db
      .select({ id: schema.campaigns.id })
      .from(schema.campaigns)
      .where(
        and(eq(schema.campaigns.id, campaignId), eq(schema.campaigns.workspaceId, workspaceId)),
      );
    if (!found) throw missing();
  }

  r.get('/workspaces/:slug/ai', { schema: { params: Params }, preHandler: member }, async () => ({
    enabled: app.deps.aiQueue !== undefined,
  }));

  r.get('/workspaces/:slug/posts', { schema: { params: Params }, preHandler: member }, (req) =>
    listPosts(app.db, ctx(req).ws.id),
  );

  r.post(
    '/workspaces/:slug/posts',
    { schema: { params: Params, body: CreatePostBody }, preHandler: creator },
    async (req, reply) => {
      const { ws, viewer } = ctx(req);
      await assertCampaign(ws.id, req.body.campaignId);
      const [row] = await app.db
        .insert(schema.posts)
        .values({ ...req.body, workspaceId: ws.id, createdBy: viewer.userId })
        .returning({ id: schema.posts.id });
      if (!row) throw new Error('post insert returned nothing');
      return reply.status(201).send(await detail(req, row.id));
    },
  );

  r.get(
    '/workspaces/:slug/posts/:id',
    { schema: { params: PostParams }, preHandler: member },
    (req) => detail(req, req.params.id),
  );

  r.patch(
    '/workspaces/:slug/posts/:id',
    { schema: { params: PostParams, body: UpdatePostBody }, preHandler: creator },
    async (req) => {
      const { ws } = ctx(req);
      await assertCampaign(ws.id, req.body.campaignId);
      await app.db.transaction(async (tx) => {
        const post = await lockPost(tx, ws.id, req.params.id);
        await assertNotLive(tx, post);
        if (Object.keys(req.body).length === 0) return;
        await contentChanged(tx, req, post, req.body);
      });
      return detail(req, req.params.id);
    },
  );

  r.delete(
    '/workspaces/:slug/posts/:id',
    { schema: { params: PostParams }, preHandler: creator },
    async (req) => {
      const { ws, viewer } = ctx(req);
      const keys = await app.db.transaction(async (tx) => {
        const post = await lockPost(tx, ws.id, req.params.id);
        await assertNotLive(tx, post);
        if (post.status === 'approved' && !can(viewer, 'post.schedule')) throw noPermission();
        const media = await mediaFor(tx, post.id);
        await note(tx, req, post.id, 'post.delete');
        await tx.delete(schema.posts).where(eq(schema.posts.id, post.id));
        return media.map((m) => m.storageKey);
      });
      // The rows are gone; a file left behind by a storage hiccup is harmless.
      for (const key of keys) await app.deps.storage.deleteObject(key).catch(() => {});
      return { ok: true };
    },
  );

  r.post(
    '/workspaces/:slug/posts/:id/media',
    { schema: { params: PostParams }, preHandler: creator },
    async (req, reply) => {
      const { ws } = ctx(req);
      // Check the post before reading a large body.
      await app.db.transaction(async (tx) => {
        await assertNotLive(tx, await lockPost(tx, ws.id, req.params.id));
      });
      const part = await req.file();
      if (!part) throw new PostError(400, 'no_file', 'Choose a photo or video to upload.');
      const media = await prepareMedia(await part.toBuffer());
      const key = `posts/${ws.id}/${req.params.id}/${randomUUID()}.${media.extension}`;
      await app.deps.storage.putObject(key, media.body, media.contentType);
      try {
        await app.db.transaction(async (tx) => {
          const post = await lockPost(tx, ws.id, req.params.id);
          await assertNotLive(tx, post);
          const existing = await mediaFor(tx, post.id);
          assertCanAdd(existing, media.kind);
          await tx.insert(schema.postMedia).values({
            postId: post.id,
            position: (existing.at(-1)?.position ?? 0) + 1,
            kind: media.kind,
            storageKey: key,
            contentType: media.contentType,
            bytes: media.body.length,
            width: media.width,
            height: media.height,
          });
          await contentChanged(tx, req, post, {});
        });
      } catch (err) {
        await app.deps.storage.deleteObject(key).catch(() => {});
        throw err;
      }
      return reply.status(201).send(await detail(req, req.params.id));
    },
  );

  r.delete(
    '/workspaces/:slug/posts/:id/media/:mediaId',
    { schema: { params: MediaParams }, preHandler: creator },
    async (req) => {
      const { ws } = ctx(req);
      const key = await app.db.transaction(async (tx) => {
        const post = await lockPost(tx, ws.id, req.params.id);
        await assertNotLive(tx, post);
        const [gone] = await tx
          .delete(schema.postMedia)
          .where(
            and(eq(schema.postMedia.id, req.params.mediaId), eq(schema.postMedia.postId, post.id)),
          )
          .returning({ key: schema.postMedia.storageKey });
        if (!gone) throw missing();
        await contentChanged(tx, req, post, {});
        return gone.key;
      });
      await app.deps.storage.deleteObject(key).catch(() => {});
      return detail(req, req.params.id);
    },
  );

  r.post(
    '/workspaces/:slug/posts/:id/draft',
    {
      schema: { params: PostParams },
      preHandler: creator,
      // Each draft costs money at the AI provider.
      config: {
        rateLimit: {
          max: 30,
          timeWindow: '1 hour',
          keyGenerator: (req: FastifyRequest) => (req.params as { slug: string }).slug,
        },
      },
    },
    async (req) => {
      const { ws } = ctx(req);
      const queue = app.deps.aiQueue;
      if (!queue) {
        throw new PostError(
          409,
          'ai_not_set_up',
          "AI drafts aren't set up yet. Write the caption yourself, or ask the Owner to add the AI key.",
        );
      }
      await app.db.transaction(async (tx) => {
        const post = await lockPost(tx, ws.id, req.params.id);
        await assertNotLive(tx, post);
        if ((await mediaFor(tx, post.id)).length === 0) {
          throw new PostError(400, 'not_ready', 'Add a photo or video first.');
        }
        await contentChanged(tx, req, post, { aiStatus: 'pending', aiError: null });
      });
      try {
        await queue.enqueue(req.params.id);
      } catch {
        await app.db
          .update(schema.posts)
          .set({ aiStatus: 'failed', aiError: "We couldn't start the draft. Try again." })
          .where(eq(schema.posts.id, req.params.id));
      }
      return detail(req, req.params.id);
    },
  );

  r.post(
    '/workspaces/:slug/posts/:id/submit',
    { schema: { params: PostParams }, preHandler: creator },
    async (req) => {
      const { ws } = ctx(req);
      await app.db.transaction(async (tx) => {
        const post = await lockPost(tx, ws.id, req.params.id);
        if (post.status === 'in_review') return;
        if (post.status !== 'draft') {
          throw new PostError(409, 'wrong_state', 'This post is already approved.');
        }
        assertReady(post, await mediaFor(tx, post.id));
        await tx
          .update(schema.posts)
          .set({ status: 'in_review', sendBackNote: null, updatedAt: now() })
          .where(eq(schema.posts.id, post.id));
        await note(tx, req, post.id, 'post.submit');
      });
      return detail(req, req.params.id);
    },
  );

  const assertFuture = (iso: string) => {
    // A minute of grace covers "post now" and a slightly slow click.
    if (new Date(iso).getTime() < now().getTime() - 60_000) {
      throw new PostError(400, 'past_time', 'Pick a post time in the future.');
    }
    return new Date(iso);
  };

  r.post(
    '/workspaces/:slug/posts/:id/approve',
    { schema: { params: PostParams, body: ApproveBody }, preHandler: member },
    async (req) => {
      const { ws, viewer } = ctx(req);
      await app.db.transaction(async (tx) => {
        const post = await lockPost(tx, ws.id, req.params.id);
        if (!mayApprove(viewer, ws, post.createdBy)) throw noPermission();
        if (post.status !== 'in_review') {
          throw new PostError(409, 'wrong_state', 'This post is not waiting for approval.');
        }
        // Nobody approves words they have not seen.
        if (post.updatedAt.toISOString() !== req.body.seenAt) {
          throw new PostError(
            409,
            'post_changed',
            'This post changed while you were looking. Check it again.',
          );
        }
        assertReady(post, await mediaFor(tx, post.id));
        const scheduledAt = assertFuture(req.body.scheduledAt);
        await tx
          .update(schema.posts)
          .set({
            status: 'approved',
            scheduledAt,
            approvedBy: viewer.userId,
            approvedAt: now(),
            aiStatus: post.aiStatus === 'pending' ? 'idle' : post.aiStatus,
            updatedAt: now(),
          })
          .where(eq(schema.posts.id, post.id));
        await tx.delete(schema.postTargets).where(eq(schema.postTargets.postId, post.id));
        await tx.insert(schema.postTargets).values(
          post.platforms.map((platform) => ({
            postId: post.id,
            platform,
            nextAttemptAt: scheduledAt,
          })),
        );
        await note(tx, req, post.id, 'post.approve', { scheduledAt: req.body.scheduledAt });
      });
      return detail(req, req.params.id);
    },
  );

  r.post(
    '/workspaces/:slug/posts/:id/send-back',
    { schema: { params: PostParams, body: SendBackBody }, preHandler: member },
    async (req) => {
      const { ws, viewer } = ctx(req);
      await app.db.transaction(async (tx) => {
        const post = await lockPost(tx, ws.id, req.params.id);
        if (!can(viewer, 'post.approve')) throw noPermission();
        if (post.status !== 'in_review') {
          throw new PostError(409, 'wrong_state', 'This post is not waiting for approval.');
        }
        await tx
          .update(schema.posts)
          .set({ status: 'draft', sendBackNote: req.body.note, updatedAt: now() })
          .where(eq(schema.posts.id, post.id));
        await note(tx, req, post.id, 'post.send_back');
      });
      return detail(req, req.params.id);
    },
  );

  r.put(
    '/workspaces/:slug/posts/:id/schedule',
    { schema: { params: PostParams, body: ScheduleBody }, preHandler: scheduler },
    async (req) => {
      const { ws } = ctx(req);
      await app.db.transaction(async (tx) => {
        const post = await lockPost(tx, ws.id, req.params.id);
        await assertNotLive(tx, post);
        if (post.status !== 'approved') {
          throw new PostError(409, 'wrong_state', 'Only an approved post can be moved.');
        }
        const scheduledAt = assertFuture(req.body.scheduledAt);
        await tx
          .update(schema.posts)
          .set({ scheduledAt, updatedAt: now() })
          .where(eq(schema.posts.id, post.id));
        await tx
          .update(schema.postTargets)
          .set({ nextAttemptAt: scheduledAt, attempts: 0, error: null, status: 'pending' })
          .where(eq(schema.postTargets.postId, post.id));
        await note(tx, req, post.id, 'post.schedule', { scheduledAt: req.body.scheduledAt });
      });
      return detail(req, req.params.id);
    },
  );

  r.post(
    '/workspaces/:slug/posts/:id/unschedule',
    { schema: { params: PostParams }, preHandler: scheduler },
    async (req) => {
      const { ws } = ctx(req);
      await app.db.transaction(async (tx) => {
        const post = await lockPost(tx, ws.id, req.params.id);
        await assertNotLive(tx, post);
        if (post.status !== 'approved' && post.status !== 'failed') {
          throw new PostError(409, 'wrong_state', 'This post is not scheduled.');
        }
        await clearApproval(tx, post.id);
        await tx
          .update(schema.posts)
          .set({ status: 'in_review', updatedAt: now() })
          .where(eq(schema.posts.id, post.id));
        await note(tx, req, post.id, 'post.unschedule');
      });
      return detail(req, req.params.id);
    },
  );

  // Failed platforms only: one that already has the post is never sent to again.
  r.post(
    '/workspaces/:slug/posts/:id/retry',
    { schema: { params: PostParams }, preHandler: scheduler },
    async (req) => {
      const { ws } = ctx(req);
      await app.db.transaction(async (tx) => {
        const post = await lockPost(tx, ws.id, req.params.id);
        const reset = await tx
          .update(schema.postTargets)
          .set({
            status: 'pending',
            attempts: 0,
            error: null,
            containerId: null,
            claimedAt: null,
            nextAttemptAt: now(),
          })
          .where(
            and(
              eq(schema.postTargets.postId, post.id),
              inArray(schema.postTargets.status, ['failed']),
            ),
          )
          .returning({ id: schema.postTargets.id });
        if (reset.length === 0) {
          throw new PostError(409, 'wrong_state', 'There is nothing to try again.');
        }
        await tx
          .update(schema.posts)
          .set({ status: 'approved', updatedAt: now() })
          .where(eq(schema.posts.id, post.id));
        await note(tx, req, post.id, 'post.retry');
      });
      return detail(req, req.params.id);
    },
  );
}
