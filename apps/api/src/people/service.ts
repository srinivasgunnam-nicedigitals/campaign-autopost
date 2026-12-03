import { and, asc, type Db, eq, gt, inArray, isNull, schema, sql } from '@cap/db';
import type { BrandAccess, PeopleList, PersonBrand, Role } from '@cap/shared';
import type { recordAudit, Tx } from '../audit.js';
import { createInvite } from '../invites/service.js';

type Audit = typeof recordAudit;

/** An unknown person, invite or brand (an archived brand counts as unknown). */
export class MissingError extends Error {}
/** The Owner already has every brand, so there is nothing to give or take. */
export class OwnerAccessError extends Error {}

/** Throws unless every brand listed exists and is not archived. */
export async function assertBrands(db: Db | Tx, brands: BrandAccess[]): Promise<string[]> {
  if (brands.length === 0) return [];
  const found = await db
    .select({ name: schema.workspaces.name })
    .from(schema.workspaces)
    .where(
      and(
        inArray(
          schema.workspaces.id,
          brands.map((b) => b.workspaceId),
        ),
        isNull(schema.workspaces.archivedAt),
      ),
    )
    .orderBy(asc(schema.workspaces.name));
  if (found.length !== brands.length) throw new MissingError();
  return found.map((w) => w.name);
}

export async function listPeople(db: Db, now: Date): Promise<PeopleList> {
  const brands = await db
    .select({
      workspaceId: schema.workspaces.id,
      name: schema.workspaces.name,
      slug: schema.workspaces.slug,
    })
    .from(schema.workspaces)
    .where(isNull(schema.workspaces.archivedAt))
    .orderBy(asc(schema.workspaces.name));
  const users = await db
    .select({
      userId: schema.users.id,
      email: schema.users.email,
      name: schema.users.name,
      isOwner: schema.users.isOwner,
    })
    .from(schema.users)
    .orderBy(asc(schema.users.email));
  const members = await db.select().from(schema.workspaceMembers);
  const open = await db
    .select()
    .from(schema.invites)
    .where(
      and(
        eq(schema.invites.kind, 'brands'),
        isNull(schema.invites.acceptedAt),
        isNull(schema.invites.revokedAt),
        gt(schema.invites.expiresAt, now),
      ),
    )
    .orderBy(asc(schema.invites.email));
  const invited = await db.select().from(schema.inviteBrands);

  // In brand-name order, which also leaves archived brands out.
  const named = (rows: { workspaceId: string; role: string }[]): PersonBrand[] =>
    brands.flatMap((b) => {
      const row = rows.find((r) => r.workspaceId === b.workspaceId);
      return row ? [{ ...b, role: row.role as Role }] : [];
    });
  return {
    brands,
    people: users.map((u) => ({
      ...u,
      brands: named(members.filter((m) => m.userId === u.userId)),
    })),
    invites: open.map((i) => ({
      id: i.id,
      email: i.email,
      expiresAt: i.expiresAt.toISOString(),
      brands: named(invited.filter((b) => b.inviteId === i.id)),
    })),
  };
}

/** The person's memberships of brands that are not archived. Call with the user row locked. */
async function current(tx: Tx, userId: string) {
  return tx
    .select({
      id: schema.workspaceMembers.id,
      workspaceId: schema.workspaceMembers.workspaceId,
      role: schema.workspaceMembers.role,
    })
    .from(schema.workspaceMembers)
    .innerJoin(schema.workspaces, eq(schema.workspaces.id, schema.workspaceMembers.workspaceId))
    .where(and(eq(schema.workspaceMembers.userId, userId), isNull(schema.workspaces.archivedAt)));
}

/**
 * Locks the person, then gives them the listed brands and roles. With `replace`, brands not
 * listed are taken away. One audit row for each brand that changes.
 */
async function apply(
  tx: Tx,
  audit: Audit,
  p: { actorId: string; userId: string; brands: BrandAccess[]; replace: boolean },
): Promise<void> {
  const [user] = await tx
    .select({ isOwner: schema.users.isOwner })
    .from(schema.users)
    .where(eq(schema.users.id, p.userId))
    .for('update');
  if (!user) throw new MissingError();
  if (user.isOwner) throw new OwnerAccessError();
  await assertBrands(tx, p.brands);
  const have = await current(tx, p.userId);
  const log = (action: string, workspaceId: string, detail: Record<string, unknown>) =>
    audit(tx, {
      actorId: p.actorId,
      workspaceId,
      action,
      targetType: 'user',
      targetId: p.userId,
      detail,
    });

  for (const { workspaceId, role } of p.brands) {
    const old = have.find((m) => m.workspaceId === workspaceId);
    if (old?.role === role) continue;
    // An invite accepted at the same moment may have added the row already.
    await tx
      .insert(schema.workspaceMembers)
      .values({ workspaceId, userId: p.userId, role })
      .onConflictDoUpdate({
        target: [schema.workspaceMembers.workspaceId, schema.workspaceMembers.userId],
        set: { role },
      });
    if (old) await log('member.role_change', workspaceId, { from: old.role, to: role });
    else await log('member.add', workspaceId, { role });
  }
  if (!p.replace) return;
  for (const old of have) {
    if (p.brands.some((b) => b.workspaceId === old.workspaceId)) continue;
    await tx.delete(schema.workspaceMembers).where(eq(schema.workspaceMembers.id, old.id));
    await log('member.remove', old.workspaceId, { role: old.role });
  }
}

export function setAccess(
  db: Db,
  audit: Audit,
  p: { actorId: string; userId: string; brands: BrandAccess[] },
): Promise<void> {
  return db.transaction((tx) => apply(tx, audit, { ...p, replace: true }));
}

export type InviteOutcome =
  | { result: 'added' }
  | { result: 'invited'; token: string; brandNames: string[] };

/**
 * An address with an account gets the brands at once; any other gets an invite. Open invites
 * for the address are closed either way, so one set of brands is ever pending.
 */
export async function invitePerson(
  db: Db,
  audit: Audit,
  p: { actorId: string; email: string; brands: BrandAccess[]; now: Date },
): Promise<InviteOutcome> {
  const brandNames = await assertBrands(db, p.brands);
  const [existing] = await db
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(sql`lower(${schema.users.email}) = ${p.email}`);
  if (!existing) {
    const { token } = await createInvite(db, audit, {
      actorId: p.actorId,
      kind: 'brands',
      brands: p.brands,
      email: p.email,
      now: p.now,
    });
    return { result: 'invited', token, brandNames };
  }
  await db.transaction(async (tx) => {
    await apply(tx, audit, {
      actorId: p.actorId,
      userId: existing.id,
      brands: p.brands,
      replace: false,
    });
    const closed = await tx
      .update(schema.invites)
      .set({ revokedAt: p.now })
      .where(
        and(
          eq(schema.invites.email, p.email),
          eq(schema.invites.kind, 'brands'),
          isNull(schema.invites.acceptedAt),
          isNull(schema.invites.revokedAt),
        ),
      )
      .returning({ id: schema.invites.id });
    for (const { id } of closed) {
      await auditRevoke(tx, audit, { actorId: p.actorId, inviteId: id, email: p.email });
    }
  });
  return { result: 'added' };
}

const openInvite = (id: string) =>
  and(
    eq(schema.invites.id, id),
    eq(schema.invites.kind, 'brands'),
    isNull(schema.invites.acceptedAt),
    isNull(schema.invites.revokedAt),
  );

const brandsOfInvite = (db: Db | Tx, inviteId: string) =>
  db
    .select({
      workspaceId: schema.inviteBrands.workspaceId,
      role: schema.inviteBrands.role,
      name: schema.workspaces.name,
    })
    .from(schema.inviteBrands)
    .innerJoin(schema.workspaces, eq(schema.workspaces.id, schema.inviteBrands.workspaceId))
    .where(and(eq(schema.inviteBrands.inviteId, inviteId), isNull(schema.workspaces.archivedAt)))
    .orderBy(asc(schema.workspaces.name));

/** One row for each brand the invite offered, or one with no brand when none are left. */
async function auditRevoke(
  tx: Tx,
  audit: Audit,
  p: { actorId: string; inviteId: string; email: string },
) {
  const brands = await brandsOfInvite(tx, p.inviteId);
  for (const brand of brands.length > 0 ? brands : [null]) {
    await audit(tx, {
      actorId: p.actorId,
      workspaceId: brand?.workspaceId ?? null,
      action: 'invite.revoke',
      targetType: 'invite',
      targetId: p.inviteId,
      detail: { email: p.email },
    });
  }
}

/** A new link for the same address and brands; the old one stops working. */
export async function resendInvite(
  db: Db,
  audit: Audit,
  p: { actorId: string; inviteId: string; now: Date },
) {
  const [invite] = await db.select().from(schema.invites).where(openInvite(p.inviteId));
  if (!invite) throw new MissingError();
  const rows = await brandsOfInvite(db, invite.id);
  if (rows.length === 0) throw new MissingError();
  const { token } = await createInvite(db, audit, {
    actorId: p.actorId,
    kind: 'brands',
    brands: rows.map((r) => ({ workspaceId: r.workspaceId, role: r.role as Role })),
    email: invite.email,
    now: p.now,
  });
  return { token, email: invite.email, brandNames: rows.map((r) => r.name) };
}

export async function cancelInvite(
  db: Db,
  audit: Audit,
  p: { actorId: string; inviteId: string; now: Date },
): Promise<void> {
  await db.transaction(async (tx) => {
    const [invite] = await tx
      .update(schema.invites)
      .set({ revokedAt: p.now })
      .where(openInvite(p.inviteId))
      .returning();
    if (!invite) throw new MissingError();
    await auditRevoke(tx, audit, { actorId: p.actorId, inviteId: invite.id, email: invite.email });
  });
}
