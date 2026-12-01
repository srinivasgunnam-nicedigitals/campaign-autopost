import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { schema, sql } from '../src/index.js';
import { type TestDb, withTestDb } from './helpers/testdb.js';

let t: TestDb;
beforeAll(async () => {
  t = await withTestDb();
});
afterAll(async () => {
  await t.teardown();
});

describe('schema constraints', () => {
  it('rejects emails that differ only by case', async () => {
    await t.db.insert(schema.users).values({ email: 'A@x.com' });
    await expect(t.db.insert(schema.users).values({ email: 'a@x.com' })).rejects.toThrow();
  });

  it('refuses to update the audit log', async () => {
    const [row] = await t.db
      .insert(schema.auditLog)
      .values({ action: 'test', targetType: 'user', targetId: '1', detail: {} })
      .returning();
    await expect(
      t.db.execute(sql`UPDATE audit_log SET action = 'changed' WHERE id = ${row?.id}`),
    ).rejects.toThrow();
    await expect(t.db.execute(sql`DELETE FROM audit_log WHERE id = ${row?.id}`)).rejects.toThrow();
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
    await expect(
      t.db.insert(schema.workspaceAccounts).values({ ...account, workspaceId: w2?.id as string }),
    ).rejects.toThrow();
  });
});
