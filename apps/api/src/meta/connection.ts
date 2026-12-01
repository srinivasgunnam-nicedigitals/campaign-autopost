import { and, asc, type Db, desc, eq, schema, sql } from '@cap/db';
import type { recordAudit } from '../audit.js';
import { encryptToken } from '../crypto/tokens.js';

export type ConnectionRow = typeof schema.metaConnections.$inferSelect;

/** Phase 1 has one Meta connection (our system user); the oldest row is it. */
export async function getConnection(db: Db): Promise<ConnectionRow | null> {
  const [row] = await db
    .select()
    .from(schema.metaConnections)
    .orderBy(asc(schema.metaConnections.createdAt))
    .limit(1);
  return row ?? null;
}

/**
 * When the current key was saved. The row is updated in place on a reconnect, so its createdAt
 * is the first connect; the latest `meta.connect` audit entry is the key's own save time.
 */
export async function connectedAt(db: Db, conn: ConnectionRow): Promise<Date> {
  const [last] = await db
    .select({ at: schema.auditLog.createdAt })
    .from(schema.auditLog)
    .where(and(eq(schema.auditLog.action, 'meta.connect'), eq(schema.auditLog.targetId, conn.id)))
    .orderBy(desc(schema.auditLog.createdAt))
    .limit(1);
  return last?.at ?? conn.createdAt;
}

/**
 * Stores the (already verified) system-user token encrypted, updating the existing row so the
 * accounts assigned through it keep pointing at it. The advisory lock stops two concurrent
 * first connects from both inserting.
 */
export async function saveConnection(
  db: Db,
  audit: typeof recordAudit,
  input: { actorId: string; token: string; label: string; businessId: string; encKey: string },
): Promise<void> {
  const tokenEnc = encryptToken(input.token, input.encKey);
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('meta_connections'))`);
    const [existing] = await tx
      .select({ id: schema.metaConnections.id })
      .from(schema.metaConnections)
      .orderBy(asc(schema.metaConnections.createdAt))
      .limit(1);
    let id: string;
    if (existing) {
      id = existing.id;
      await tx
        .update(schema.metaConnections)
        .set({
          tokenEnc,
          label: input.label,
          businessId: input.businessId,
          // A new key has not been checked yet.
          lastCheckedAt: null,
          lastCheckOk: null,
        })
        .where(eq(schema.metaConnections.id, id));
    } else {
      const [row] = await tx
        .insert(schema.metaConnections)
        .values({ tokenEnc, label: input.label, businessId: input.businessId })
        .returning({ id: schema.metaConnections.id });
      if (!row) throw new Error('meta connection insert returned nothing');
      id = row.id;
    }
    await audit(tx, {
      actorId: input.actorId,
      workspaceId: null,
      action: 'meta.connect',
      targetType: 'meta_connection',
      targetId: id,
      detail: { label: input.label, replaced: Boolean(existing) },
    });
  });
}
