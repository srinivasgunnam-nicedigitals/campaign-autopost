import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { users } from './users.js';
import { workspaces } from './workspaces.js';

const textList = (name: string) => text(name).array().notNull().default(sql`'{}'::text[]`);
const at = (name: string) => timestamp(name, { withTimezone: true });

export const brandProfiles = pgTable('brand_profiles', {
  workspaceId: uuid('workspace_id')
    .primaryKey()
    .references(() => workspaces.id),
  voice: text('voice').notNull().default(''),
  bannedWords: textList('banned_words'),
  brandHashtags: textList('brand_hashtags'),
  bestPosts: textList('best_posts'),
  updatedAt: at('updated_at').notNull().defaultNow(),
});

export const campaigns = pgTable(
  'campaigns',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id),
    name: text('name').notNull(),
    goal: text('goal').notNull().default(''),
    offer: text('offer').notNull().default(''),
    audience: text('audience').notNull().default(''),
    cta: text('cta').notNull().default(''),
    link: text('link').notNull().default(''),
    hashtags: textList('hashtags'),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (t) => [index('campaigns_workspace_idx').on(t.workspaceId)],
);

export const posts = pgTable(
  'posts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id),
    campaignId: uuid('campaign_id').references(() => campaigns.id),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    status: text('status').notNull().default('draft'),
    platforms: textList('platforms'),
    note: text('note').notNull().default(''),
    sendBackNote: text('send_back_note'),
    instagramCaption: text('instagram_caption').notNull().default(''),
    facebookCaption: text('facebook_caption').notNull().default(''),
    hashtags: textList('hashtags'),
    altText: text('alt_text').notNull().default(''),
    coverText: text('cover_text').notNull().default(''),
    aiStatus: text('ai_status').notNull().default('idle'),
    aiError: text('ai_error'),
    ai: jsonb('ai'),
    scheduledAt: at('scheduled_at'),
    approvedBy: uuid('approved_by').references(() => users.id),
    approvedAt: at('approved_at'),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    index('posts_workspace_status_idx').on(t.workspaceId, t.status),
    check(
      'posts_status_check',
      sql`${t.status} in ('draft','in_review','approved','published','failed')`,
    ),
    check('posts_ai_status_check', sql`${t.aiStatus} in ('idle','pending','done','failed')`),
  ],
);

export const postMedia = pgTable(
  'post_media',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    postId: uuid('post_id')
      .notNull()
      .references(() => posts.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    kind: text('kind').notNull(),
    storageKey: text('storage_key').notNull(),
    contentType: text('content_type').notNull(),
    bytes: integer('bytes').notNull(),
    width: integer('width'),
    height: integer('height'),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (t) => [
    index('post_media_post_idx').on(t.postId),
    check('post_media_kind_check', sql`${t.kind} in ('image','video')`),
  ],
);

// One row per platform of an approved post: what the publisher works from and records into.
export const postTargets = pgTable(
  'post_targets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    postId: uuid('post_id')
      .notNull()
      .references(() => posts.id, { onDelete: 'cascade' }),
    platform: text('platform').notNull(),
    status: text('status').notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    nextAttemptAt: at('next_attempt_at').notNull(),
    claimedAt: at('claimed_at'),
    containerId: text('container_id'),
    externalId: text('external_id'),
    error: text('error'),
    publishedAt: at('published_at'),
    /** Meta's numbers for the post (PostMetrics), read back by the worker. */
    metrics: jsonb('metrics'),
    metricsAt: at('metrics_at'),
    permalink: text('permalink'),
  },
  (t) => [
    unique('post_targets_post_platform_unique').on(t.postId, t.platform),
    index('post_targets_due_idx').on(t.status, t.nextAttemptAt),
    check(
      'post_targets_status_check',
      sql`${t.status} in ('pending','publishing','published','failed')`,
    ),
  ],
);
