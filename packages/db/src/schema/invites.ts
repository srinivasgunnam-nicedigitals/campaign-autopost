import { sql } from 'drizzle-orm';
import {
  check,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { users } from './users.js';
import { workspaces } from './workspaces.js';

// `kind` says what accepting grants: 'owner', or the brands listed in invite_brands.
// workspaceId and role are from before migration 0005 and are no longer read or written.
export const invites = pgTable(
  'invites',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: text('email').notNull(),
    kind: text('kind').notNull().default('brands'),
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
    // One open invite per (email, kind).
    uniqueIndex('invites_one_open_per_email_kind')
      .on(t.email, t.kind)
      .where(sql`${t.acceptedAt} is null and ${t.revokedAt} is null`),
    check('invites_kind_check', sql`${t.kind} in ('owner','brands')`),
  ],
);

export const inviteBrands = pgTable(
  'invite_brands',
  {
    inviteId: uuid('invite_id')
      .notNull()
      .references(() => invites.id, { onDelete: 'cascade' }),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id),
    role: text('role').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.inviteId, t.workspaceId] }),
    check('invite_brands_role_check', sql`${t.role} in ('creator','approver','admin')`),
  ],
);
