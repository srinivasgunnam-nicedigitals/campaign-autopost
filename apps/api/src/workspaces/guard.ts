import { and, eq, schema } from '@cap/db';
import { type Action, can, type Role } from '@cap/shared';
import type { FastifyReply, FastifyRequest } from 'fastify';

export interface WorkspaceRow {
  id: string;
  name: string;
  slug: string;
  allowSelfApproval: boolean;
  archivedAt: Date | null;
}

declare module 'fastify' {
  interface FastifyRequest {
    workspace: WorkspaceRow | null;
    role: Role | null;
  }
}

export const notFound = (reply: FastifyReply) =>
  reply.status(404).send({ error: { code: 'not_found', message: "We couldn't find that." } });

export const forbidden = (reply: FastifyReply) =>
  reply
    .status(403)
    .send({ error: { code: 'forbidden', message: "You don't have permission to do that" } });

/** For routes above every brand: the Owner only. Run after `requireUser`. */
export async function requireOwner(req: FastifyRequest, reply: FastifyReply) {
  if (!req.user || !can({ isOwner: req.user.isOwner, role: null }, 'team.manage')) {
    return forbidden(reply);
  }
}

/**
 * Per-request guard for routes with `:slug`. Run after `requireUser`. Membership is read
 * from the database every time (no cache), so a removed member loses access at once.
 * A missing workspace and a non-member get the identical 404 so existence never leaks.
 * With no action, any member passes (read access).
 */
export function requireWorkspace(action?: Action) {
  return async (req: FastifyRequest, reply: FastifyReply): Promise<void> => {
    const user = req.user;
    const { slug } = req.params as { slug: string };
    if (!user) return notFound(reply);
    const db = req.server.db;
    const [ws] = await db.select().from(schema.workspaces).where(eq(schema.workspaces.slug, slug));
    if (!ws || (ws.archivedAt && !user.isOwner)) return notFound(reply);
    const [member] = await db
      .select({ role: schema.workspaceMembers.role })
      .from(schema.workspaceMembers)
      .where(
        and(
          eq(schema.workspaceMembers.workspaceId, ws.id),
          eq(schema.workspaceMembers.userId, user.id),
        ),
      );
    if (!member && !user.isOwner) return notFound(reply);
    const role = (member?.role ?? null) as Role | null;
    if (action && !can({ isOwner: user.isOwner, role }, action)) return forbidden(reply);
    req.workspace = ws;
    req.role = role;
  };
}
