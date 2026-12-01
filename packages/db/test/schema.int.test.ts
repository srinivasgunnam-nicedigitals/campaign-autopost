import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq, schema, sql } from '../src/index.js';
import { type TestDb, withTestDb } from './helpers/testdb.js';

let t: TestDb;
beforeAll(async () => {
  t = await withTestDb();
});
afterAll(async () => {
  await t.teardown();
});

interface PgError {
  code?: string;
  constraint_name?: string;
  message?: string;
}

/** Runs `p`, expects it to fail, and returns the underlying Postgres error (drizzle wraps it in `cause`). */
async function pgError(p: PromiseLike<unknown>): Promise<PgError> {
  try {
    await p;
  } catch (err) {
    const e = err as { cause?: PgError } & PgError;
    return e.cause ?? e;
  }
  throw new Error('expected the statement to fail, but it succeeded');
}

describe('schema constraints', () => {
  it('rejects emails that differ only by case', async () => {
    await t.db.insert(schema.users).values({ email: 'A@x.com' });
    const err = await pgError(t.db.insert(schema.users).values({ email: 'a@x.com' }));
    expect(err.code).toBe('23505');
    expect(err.constraint_name).toBe('users_email_lower_unique');
  });

  it('refuses to update or delete audit log rows, and the row survives', async () => {
    const [row] = await t.db
      .insert(schema.auditLog)
      .values({ action: 'test', targetType: 'user', targetId: '1', detail: {} })
      .returning();
    const id = row?.id as string;

    const upd = await pgError(
      t.db.execute(sql`UPDATE audit_log SET action = 'changed' WHERE id = ${id}`),
    );
    expect(upd.message).toContain('audit_log is append-only');
    const del = await pgError(t.db.execute(sql`DELETE FROM audit_log WHERE id = ${id}`));
    expect(del.message).toContain('audit_log is append-only');

    const after = await t.db.select().from(schema.auditLog).where(eq(schema.auditLog.id, id));
    expect(after).toHaveLength(1);
    expect(after[0]?.action).toBe('test');
  });

  it('does not let one Meta account belong to two workspaces', async () => {
    const [conn] = await t.db
      .insert(schema.metaConnections)
      .values({ businessId: 'b1', tokenEnc: 'enc', label: 'main' })
      .returning();
    const [w1, w2] = await t.db
      .insert(schema.workspaces)
      .values([
        { name: 'One', slug: 'one' },
        { name: 'Two', slug: 'two' },
      ])
      .returning();
    const account = {
      platform: 'instagram',
      externalId: '123',
      displayName: 'brand',
      connectionId: conn?.id as string,
    };
    await t.db
      .insert(schema.workspaceAccounts)
      .values({ ...account, workspaceId: w1?.id as string });
    const err = await pgError(
      t.db.insert(schema.workspaceAccounts).values({ ...account, workspaceId: w2?.id as string }),
    );
    expect(err.code).toBe('23505');
    expect(err.constraint_name).toBe('workspace_accounts_platform_external_unique');
  });
});
