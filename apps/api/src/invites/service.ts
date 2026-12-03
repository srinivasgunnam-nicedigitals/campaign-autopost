import { createHash, randomBytes } from 'node:crypto';
import { and, asc, type Db, eq, gt, isNull, schema, sql } from '@cap/db';
import type { BrandAccess, Role } from '@cap/shared';
import type { recordAudit, Tx } from '../audit.js';

export const INVITE_TTL_MS = 7 * 24 * 3600 * 1000;

type Audit = typeof recordAudit;

export class InviteExpiredError extends Error {}
export class AlreadyMemberError extends Error {}
export class LoginRequiredError extends Error {
  constructor(readonly email: string) {
    super(`Log in as ${email} to accept this invite`);
  }
}
/** A new account needs a name and password; the invite is left unused. */
export class ProfileRequiredError extends Error {}

// Only the hash is stored, so a database leak does not hand out live invites.
export const hashInviteToken = (token: string) => createHash('sha256').update(token).digest('hex');

const emailMatch = (email: string) => sql`lower(${schema.users.email}) = ${email}`;

export interface CreateInviteInput {
  /** null = a system action (the owner:create command). */
  actorId: string | null;
  kind: 'owner' | 'brands';
  /** What accepting a `brands` invite grants; empty for an Owner invite. */
  brands: BrandAccess[];
  email: string;
  now: Date;
  /** Merged into the audit detail, e.g. { via: 'cli' }. */
  auditExtra?: Record<string, unknown>;
}

/** Stores a fresh invite (replacing any pending one of its kind for the email) and returns the raw token. */
export async function createInvite(
  db: Db,
  audit: Audit,
  input: CreateInviteInput,
): Promise<{ token: string; expiresAt: Date }> {
  const { actorId, kind, brands, email, now, auditExtra } = input;
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(now.getTime() + INVITE_TTL_MS);
  // Two simultaneous re-invites both revoke the same old row and then race to insert; the
  // partial unique index lets one win. The loser retries, revoking the winner's row, so
  // exactly one token stays live.
  for (let attempt = 1; ; attempt++) {
    try {
      await insertInvite();
      return { token, expiresAt };
    } catch (err) {
      if (attempt >= 3 || constraintOf(err) !== OPEN_INVITE_INDEX) throw err;
    }
  }
  function insertInvite() {
    return db.transaction(async (tx) => {
      if (kind === 'owner') {
        const [existing] = await tx.select().from(schema.users).where(emailMatch(email));
        if (existing?.isOwner) throw new AlreadyMemberError('That person is already an Owner');
      }
      // One open invite per (email, kind): the older link stops working. Revoked rows leave
      // the partial unique index, so the insert below cannot collide with them.
      await tx
        .update(schema.invites)
        .set({ revokedAt: now })
        .where(
          and(
            eq(schema.invites.email, email),
            eq(schema.invites.kind, kind),
            isNull(schema.invites.acceptedAt),
            isNull(schema.invites.revokedAt),
          ),
        );
      const [row] = await tx
        .insert(schema.invites)
        .values({
          email,
          kind,
          tokenHash: hashInviteToken(token),
          invitedBy: actorId,
          expiresAt,
        })
        .returning({ id: schema.invites.id });
      if (!row) throw new Error('invite insert returned no row');
      if (brands.length > 0) {
        await tx
          .insert(schema.inviteBrands)
          .values(brands.map((b) => ({ inviteId: row.id, ...b })));
      }
      // One row for each brand affected, or one for an Owner invite.
      for (const brand of brands.length > 0 ? brands : [null]) {
        await audit(tx, {
          actorId,
          workspaceId: brand?.workspaceId ?? null,
          action: 'invite.create',
          targetType: 'invite',
          targetId: row.id,
          detail: { email, kind, role: brand?.role ?? null, ...auditExtra },
        });
      }
    });
  }
}

/** The invite's brands that still exist, in name order. */
function invitedBrands(db: Db | Tx, inviteId: string) {
  return db
    .select({
      workspaceId: schema.inviteBrands.workspaceId,
      role: schema.inviteBrands.role,
      name: schema.workspaces.name,
      slug: schema.workspaces.slug,
    })
    .from(schema.inviteBrands)
    .innerJoin(schema.workspaces, eq(schema.workspaces.id, schema.inviteBrands.workspaceId))
    .where(and(eq(schema.inviteBrands.inviteId, inviteId), isNull(schema.workspaces.archivedAt)))
    .orderBy(asc(schema.workspaces.name));
}

/** What the invite page shows; null when the token is unknown, used or expired. */
export async function previewInvite(db: Db, token: string, now: Date) {
  const [row] = await db
    .select({ id: schema.invites.id, email: schema.invites.email, kind: schema.invites.kind })
    .from(schema.invites)
    .where(
      and(
        eq(schema.invites.tokenHash, hashInviteToken(token)),
        isNull(schema.invites.acceptedAt),
        isNull(schema.invites.revokedAt),
        gt(schema.invites.expiresAt, now),
      ),
    );
  if (!row) return null;
  const brands = await invitedBrands(db, row.id);
  return {
    email: row.email,
    kind: row.kind as 'owner' | 'brands',
    brands: brands.map((b) => ({ name: b.name, role: b.role as Role })),
  };
}

export interface AcceptInput {
  token: string;
  now: Date;
  /** The logged-in user, if any. */
  sessionUserId: string | null;
  name?: string;
  passwordHash?: string;
}

export interface AcceptResult {
  userId: string;
  email: string;
  isNewUser: boolean;
  isOwner: boolean;
  workspaceSlug: string | null;
}

const OPEN_INVITE_INDEX = 'invites_one_open_per_email_kind';
const USER_EMAIL_INDEX = 'users_email_lower_unique';

/** The violated constraint's name when err is a Postgres unique violation (possibly wrapped). */
function constraintOf(err: unknown): string | null {
  const e = err as {
    code?: string;
    constraint_name?: string;
    cause?: { code?: string; constraint_name?: string };
  };
  const pg = e?.code === '23505' ? e : e?.cause?.code === '23505' ? e.cause : null;
  return pg?.constraint_name ?? null;
}

/**
 * Claims the invite and applies it in one transaction. The claim UPDATE is what makes a
 * double or concurrent accept safe: the second caller waits on the row lock, re-checks
 * `accepted_at IS NULL`, finds nothing and gets InviteExpiredError. Any later failure
 * (wrong login, missing profile) rolls the claim back so the invite stays usable.
 */
export async function acceptInvite(
  db: Db,
  audit: Audit,
  input: AcceptInput,
): Promise<AcceptResult> {
  const { token, now, sessionUserId, name, passwordHash } = input;
  try {
    return await db.transaction(async (tx) => {
      const [invite] = await tx
        .update(schema.invites)
        .set({ acceptedAt: now })
        .where(
          and(
            eq(schema.invites.tokenHash, hashInviteToken(token)),
            isNull(schema.invites.acceptedAt),
            isNull(schema.invites.revokedAt),
            gt(schema.invites.expiresAt, now),
          ),
        )
        .returning();
      if (!invite) throw new InviteExpiredError();

      // Only the kind says who becomes an Owner; brand rows can never do that.
      const isOwnerInvite = invite.kind === 'owner';
      const brands = isOwnerInvite ? [] : await invitedBrands(tx, invite.id);

      const [existing] = await tx.select().from(schema.users).where(emailMatch(invite.email));
      let userId: string;
      let isOwner: boolean;
      if (existing) {
        // Never attach a membership to an account the caller has not proved they control.
        if (sessionUserId !== existing.id) throw new LoginRequiredError(invite.email);
        if (isOwnerInvite && existing.isOwner) {
          throw new AlreadyMemberError('You are already an Owner');
        }
        userId = existing.id;
        isOwner = existing.isOwner || isOwnerInvite;
        if (isOwnerInvite) {
          await tx.update(schema.users).set({ isOwner: true }).where(eq(schema.users.id, userId));
        }
      } else {
        if (!name || !passwordHash) throw new ProfileRequiredError();
        const [created] = await tx
          .insert(schema.users)
          .values({ email: invite.email, name, passwordHash, isOwner: isOwnerInvite })
          .returning({ id: schema.users.id });
        if (!created) throw new Error('user insert returned no row');
        userId = created.id;
        isOwner = isOwnerInvite;
      }
      if (brands.length > 0) {
        // A brand the person already has keeps the role they have now.
        await tx
          .insert(schema.workspaceMembers)
          .values(brands.map((b) => ({ workspaceId: b.workspaceId, userId, role: b.role as Role })))
          .onConflictDoNothing();
      }
      for (const brand of brands.length > 0 ? brands : [null]) {
        await audit(tx, {
          actorId: userId,
          workspaceId: brand?.workspaceId ?? null,
          action: 'invite.accept',
          targetType: 'invite',
          targetId: invite.id,
          detail: { role: brand?.role ?? null, newUser: !existing },
        });
      }
      const workspaceSlug = brands[0]?.slug ?? null;
      return { userId, email: invite.email, isNewUser: !existing, isOwner, workspaceSlug };
    });
  } catch (err) {
    const violated = constraintOf(err);
    // An account appeared under this email after our lookup: same rule as any existing account.
    if (violated === USER_EMAIL_INDEX) {
      const [invite] = await db
        .select({ email: schema.invites.email })
        .from(schema.invites)
        .where(eq(schema.invites.tokenHash, hashInviteToken(token)));
      throw new LoginRequiredError(invite?.email ?? 'your account');
    }
    throw err;
  }
}
