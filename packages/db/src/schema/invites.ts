import { sql } from 'drizzle-orm';
import { pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { users } from './users.js';
import { workspaces } from './workspaces.js';

// workspaceId null means an Owner invite.
export const invites = pgTable(
  'invites',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: text('email').notNull(),
    workspaceId: uuid('workspace_id').references(() => workspaces.id),
    role: text('role'),
    tokenHash: text('token_hash').notNull().unique(),
    // Null for an invite minted by the owner:create command (no signed-in actor yet).
    invitedBy: uuid('invited_by').references(() => users.id),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    // Set when a newer invite for the same email + brand replaces this one.
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // One open invite per (email, brand); null workspace (Owner invite) is coalesced
    // because NULLs never collide in a unique index.
    uniqueIndex('invites_one_open_per_email_workspace')
      .on(t.email, sql`coalesce(${t.workspaceId}, '00000000-0000-0000-0000-000000000000'::uuid)`)
      .where(sql`${t.acceptedAt} is null and ${t.revokedAt} is null`),
  ],
);
