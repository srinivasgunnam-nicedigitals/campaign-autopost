import { and, type Db, eq, schema } from '@cap/db';
import type { Role } from '@cap/shared';
import type { recordAudit, Tx } from '../audit.js';

export type Audit = typeof recordAudit;

export function slugify(name: string): string {
  const s = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '');
  return s || 'brand';
}

function isUniqueViolation(err: unknown): boolean {
  let e: unknown = err;
  while (e && typeof e === 'object') {
    if ((e as { code?: string }).code === '23505') return true;
    e = (e as { cause?: unknown }).cause;
  }
  return false;
}

/** Creates a workspace with a unique slug; the unique index arbitrates races, we retry on 23505. */
export async function createWorkspace(db: Db, audit: Audit, actorId: string, name: string) {
  const base = slugify(name);
  const taken = new Set(
    (await db.select({ slug: schema.workspaces.slug }).from(schema.workspaces)).map((r) => r.slug),
  );
  for (let n = 1; ; n++) {
    const suffix = n === 1 ? '' : `-${n}`;
    const slug = `${base.slice(0, 60 - suffix.length)}${suffix}`;
    if (taken.has(slug)) continue;
    try {
      return await db.transaction(async (tx) => {
        const [ws] = await tx.insert(schema.workspaces).values({ name, slug }).returning();
        if (!ws) throw new Error('insert returned no row');
        await audit(tx, {
          actorId,
          workspaceId: ws.id,
          action: 'workspace.create',
          targetType: 'workspace',
          targetId: ws.id,
          detail: { name, slug },
        });
        return ws;
      });
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
      taken.add(slug);
    }
  }
}

export class LastAdminError extends Error {}

/** Locks the workspace's admin rows and throws if `userId` is the only admin. */
async function assertNotLastAdmin(tx: Tx, workspaceId: string, userId: string): Promise<void> {
  const admins = await tx
    .select({ userId: schema.workspaceMembers.userId })
    .from(schema.workspaceMembers)
    .where(
      and(
        eq(schema.workspaceMembers.workspaceId, workspaceId),
        eq(schema.workspaceMembers.role, 'admin'),
      ),
    )
    .for('update');
  if (admins.length <= 1 && admins.some((a) => a.userId === userId)) throw new LastAdminError();
}

async function lockMember(tx: Tx, workspaceId: string, userId: string) {
  const [m] = await tx
    .select()
    .from(schema.workspaceMembers)
    .where(
      and(
        eq(schema.workspaceMembers.workspaceId, workspaceId),
        eq(schema.workspaceMembers.userId, userId),
      ),
    )
    .for('update');
  return m;
}

/** Returns false when the user is not a member. Throws LastAdminError on the last admin. */
export async function changeRole(
  db: Db,
  audit: Audit,
  p: { actorId: string; workspaceId: string; userId: string; role: Role },
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const m = await lockMember(tx, p.workspaceId, p.userId);
    if (!m) return false;
    if (m.role === 'admin' && p.role !== 'admin') {
      await assertNotLastAdmin(tx, p.workspaceId, p.userId);
    }
    await tx
      .update(schema.workspaceMembers)
      .set({ role: p.role })
      .where(eq(schema.workspaceMembers.id, m.id));
    await audit(tx, {
      actorId: p.actorId,
      workspaceId: p.workspaceId,
      action: 'member.role_change',
      targetType: 'user',
      targetId: p.userId,
      detail: { from: m.role, to: p.role },
    });
    return true;
  });
}

export async function removeMember(
  db: Db,
  audit: Audit,
  p: { actorId: string; workspaceId: string; userId: string },
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const m = await lockMember(tx, p.workspaceId, p.userId);
    if (!m) return false;
    if (m.role === 'admin') await assertNotLastAdmin(tx, p.workspaceId, p.userId);
    await tx.delete(schema.workspaceMembers).where(eq(schema.workspaceMembers.id, m.id));
    await audit(tx, {
      actorId: p.actorId,
      workspaceId: p.workspaceId,
      action: 'member.remove',
      targetType: 'user',
      targetId: p.userId,
      detail: { role: m.role },
    });
    return true;
  });
}
