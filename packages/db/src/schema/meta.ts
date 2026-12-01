import { sql } from 'drizzle-orm';
import { boolean, check, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import { workspaces } from './workspaces.js';

// One row in practice; Owner-only.
export const metaConnections = pgTable('meta_connections', {
  id: uuid('id').primaryKey().defaultRandom(),
  businessId: text('business_id').notNull(),
  tokenEnc: text('token_enc').notNull(),
  label: text('label').notNull(),
  lastCheckedAt: timestamp('last_checked_at', { withTimezone: true }),
  lastCheckOk: boolean('last_check_ok'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const workspaceAccounts = pgTable(
  'workspace_accounts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id),
    platform: text('platform').notNull(),
    externalId: text('external_id').notNull(),
    displayName: text('display_name').notNull(),
    // Instagram only: the Facebook Page it publishes through. Not a credential: the Page's token
    // is fetched live with the system-user token at use, so a reconnect is all a rotation needs.
    linkedPageId: text('linked_page_id'),
    connectionId: uuid('connection_id')
      .notNull()
      .references(() => metaConnections.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('workspace_accounts_platform_external_unique').on(t.platform, t.externalId),
    check(
      'workspace_accounts_platform_check',
      sql`${t.platform} in ('facebook','instagram','whatsapp')`,
    ),
  ],
);
