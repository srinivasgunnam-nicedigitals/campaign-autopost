import { eq, schema } from '@cap/db';
import { CreateWorkspaceBody, can, MemberRoleBody } from '@cap/shared';
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { recordAudit } from '../audit.js';
import { forbidden, notFound, requireWorkspace, type WorkspaceRow } from './guard.js';
import { changeRole, createWorkspace, LastAdminError, removeMember } from './service.js';

const PatchWorkspaceBody = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  allowSelfApproval: z.boolean().optional(),
});
const Params = z.object({ slug: z.string() });
const MemberParams = z.object({ slug: z.string(), userId: z.uuid() });

const summary = (w: WorkspaceRow) => ({
  id: w.id,
  name: w.name,
  slug: w.slug,
  allowSelfApproval: w.allowSelfApproval,
});

const lastAdmin = (reply: FastifyReply) =>
  reply
    .status(409)
    .send({ error: { code: 'last_admin', message: 'A brand needs at least one admin' } });

export async function workspaceRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const audit = () => app.deps.audit ?? recordAudit;

  r.post(
    '/workspaces',
    { schema: { body: CreateWorkspaceBody }, preHandler: app.requireUser },
    async (req, reply) => {
      const user = req.user;
      if (!user || !can({ isOwner: user.isOwner, role: null }, 'workspace.create')) {
        return forbidden(reply);
      }
      const ws = await createWorkspace(app.db, audit(), user.id, req.body.name);
      return reply.status(201).send(summary(ws));
    },
  );

  r.get(
    '/workspaces/:slug',
    { schema: { params: Params }, preHandler: [app.requireUser, requireWorkspace()] },
    async (req) => ({ ...summary(req.workspace as WorkspaceRow), role: req.role }),
  );

  r.patch(
    '/workspaces/:slug',
    {
      schema: { params: Params, body: PatchWorkspaceBody },
      preHandler: [app.requireUser, requireWorkspace('brand.settings')],
    },
    async (req, reply) => {
      const user = req.user;
      const ws = req.workspace as WorkspaceRow;
      const { name, allowSelfApproval } = req.body;
      if (
        allowSelfApproval !== undefined &&
        !can({ isOwner: user?.isOwner ?? false, role: req.role }, 'workspace.selfApproval')
      ) {
        return forbidden(reply);
      }
      const set: { name?: string; allowSelfApproval?: boolean } = {};
      if (name !== undefined) set.name = name;
      if (allowSelfApproval !== undefined) set.allowSelfApproval = allowSelfApproval;
      if (Object.keys(set).length === 0) return summary(ws);
      const updated = await app.db.transaction(async (tx) => {
        const [row] = await tx
          .update(schema.workspaces)
          .set(set)
          .where(eq(schema.workspaces.id, ws.id))
          .returning();
        await audit()(tx, {
          actorId: user?.id ?? null,
          workspaceId: ws.id,
          action: 'workspace.update',
          targetType: 'workspace',
          targetId: ws.id,
          detail: set,
        });
        return row as WorkspaceRow;
      });
      return summary(updated);
    },
  );

  r.get(
    '/workspaces/:slug/members',
    { schema: { params: Params }, preHandler: [app.requireUser, requireWorkspace()] },
    async (req) => {
      const ws = req.workspace as WorkspaceRow;
      return app.db
        .select({
          userId: schema.users.id,
          email: schema.users.email,
          name: schema.users.name,
          role: schema.workspaceMembers.role,
        })
        .from(schema.workspaceMembers)
        .innerJoin(schema.users, eq(schema.users.id, schema.workspaceMembers.userId))
        .where(eq(schema.workspaceMembers.workspaceId, ws.id))
        .orderBy(schema.users.email);
    },
  );

  r.patch(
    '/workspaces/:slug/members/:userId',
    {
      schema: { params: MemberParams, body: MemberRoleBody },
      preHandler: [app.requireUser, requireWorkspace('team.manage')],
    },
    async (req, reply) => {
      const user = req.user;
      if (!user) return notFound(reply);
      const ws = req.workspace as WorkspaceRow;
      try {
        const found = await changeRole(app.db, audit(), {
          actorId: user.id,
          workspaceId: ws.id,
          userId: req.params.userId,
          role: req.body.role,
        });
        return found ? { ok: true } : notFound(reply);
      } catch (err) {
        if (err instanceof LastAdminError) return lastAdmin(reply);
        throw err;
      }
    },
  );

  r.delete(
    '/workspaces/:slug/members/:userId',
    {
      schema: { params: MemberParams },
      preHandler: [app.requireUser, requireWorkspace('team.manage')],
    },
    async (req, reply) => {
      const user = req.user;
      if (!user) return notFound(reply);
      const ws = req.workspace as WorkspaceRow;
      try {
        const found = await removeMember(app.db, audit(), {
          actorId: user.id,
          workspaceId: ws.id,
          userId: req.params.userId,
        });
        return found ? { ok: true } : notFound(reply);
      } catch (err) {
        if (err instanceof LastAdminError) return lastAdmin(reply);
        throw err;
      }
    },
  );
}
