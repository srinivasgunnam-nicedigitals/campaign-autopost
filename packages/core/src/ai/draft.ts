import { and, asc, type Db, desc, eq, ne, schema } from '@cap/db';
import { type AiNotes, applyGuardrails, DRAFTS, LIMITS } from '@cap/shared';
import { z } from 'zod';
import type { Storage } from '../storage.js';
import { extractFrames } from './frames.js';
import { type Brief, briefText, REPLY_SCHEMA, SYSTEM } from './prompt.js';
import { AiError, type AiMedia, type AiProvider } from './types.js';

export interface DraftDeps {
  db: Db;
  storage: Pick<Storage, 'getObject'>;
  ai: AiProvider;
  frames?: (video: Buffer) => Promise<Buffer[]>;
  log?: (obj: Record<string, unknown>) => void;
}

const Reply = z.object({
  summary: z.string(),
  instagram: z.object({
    hook: z.string(),
    caption: z.string(),
    hashtags: z.array(z.string()),
    altText: z.string(),
    coverText: z.string(),
  }),
  facebook: z.object({ caption: z.string(), callToAction: z.string() }),
  alternatives: z.array(z.string()),
  issues: z.array(z.string()),
});
type Reply = z.infer<typeof Reply>;

const MESSAGES = {
  key: "The AI service didn't accept our key. Write the caption yourself and tell the Owner.",
  busy: 'The AI service is busy. Try again in a few minutes.',
  refused: "The AI wouldn't write about this one. Write the caption yourself.",
  other: "We couldn't get a draft this time. Try again, or write the caption yourself.",
} as const;
const NO_VIDEO = "The AI couldn't watch the video, so check the captions against it.";

const parse = (text: string): Reply => {
  // Some models wrap the JSON in a code fence.
  const body = text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1);
  const result = Reply.safeParse(JSON.parse(body));
  if (!result.success) throw new AiError('other');
  return result.data;
};

const join = (...parts: string[]) =>
  parts
    .map((p) => p.trim())
    .filter(Boolean)
    .join('\n\n');
const cut = (s: string, max: number) => s.slice(0, max);

async function context(deps: DraftDeps, post: typeof schema.posts.$inferSelect) {
  const { db } = deps;
  const [ws] = await db
    .select()
    .from(schema.workspaces)
    .where(eq(schema.workspaces.id, post.workspaceId));
  const [profile] = await db
    .select()
    .from(schema.brandProfiles)
    .where(eq(schema.brandProfiles.workspaceId, post.workspaceId));
  const [campaign] = post.campaignId
    ? await db.select().from(schema.campaigns).where(eq(schema.campaigns.id, post.campaignId))
    : [];
  const rows = await db
    .select()
    .from(schema.postMedia)
    .where(eq(schema.postMedia.postId, post.id))
    .orderBy(asc(schema.postMedia.position));

  const media: AiMedia[] = [];
  const notes: string[] = [];
  for (const row of rows) {
    const data = await deps.storage.getObject(row.storageKey);
    if (row.kind === 'image' || deps.ai.readsVideo(data.length)) {
      media.push({ contentType: row.contentType, data });
      continue;
    }
    const frames = await (deps.frames ?? extractFrames)(data);
    if (frames.length === 0) notes.push(NO_VIDEO);
    media.push(...frames.map((f) => ({ contentType: 'image/jpeg', data: f })));
  }

  // Include unpublished drafts so posts drafted together can have different openings.
  const recentPosts = await db
    .select({ caption: schema.posts.instagramCaption, hashtags: schema.posts.hashtags })
    .from(schema.posts)
    .where(
      and(
        eq(schema.posts.workspaceId, post.workspaceId),
        ne(schema.posts.id, post.id),
        ne(schema.posts.instagramCaption, ''),
      ),
    )
    .orderBy(desc(schema.posts.updatedAt), desc(schema.posts.id))
    .limit(DRAFTS.recentCaptions);

  const brief: Brief = {
    brandName: ws?.name ?? '',
    voice: profile?.voice ?? '',
    bannedWords: profile?.bannedWords ?? [],
    brandHashtags: profile?.brandHashtags ?? [],
    bestPosts: profile?.bestPosts ?? [],
    recentPosts: recentPosts.map(({ caption, hashtags }) => ({
      caption: cut(caption, DRAFTS.recentCaptionChars),
      hashtags,
    })),
    campaign: campaign ?? null,
    note: post.note,
    isVideo: rows.some((r) => r.kind === 'video'),
  };
  return { brief, media, notes };
}

async function write(deps: DraftDeps, brief: Brief, media: AiMedia[]) {
  const rules = {
    brandHashtags: brief.brandHashtags,
    campaignHashtags: brief.campaign?.hashtags ?? [],
    bannedWords: brief.bannedWords,
    offer: brief.campaign?.offer ?? '',
    recentHooks: brief.recentPosts.map(({ caption }) => caption.split('\n')[0] ?? ''),
  };
  const attempt = async (feedback: string) => {
    const reply = parse(
      await deps.ai.generate({
        system: SYSTEM,
        text: briefText(brief) + feedback,
        media,
        schema: REPLY_SCHEMA,
      }),
    );
    const captions = {
      instagramCaption: join(reply.instagram.hook, reply.instagram.caption),
      facebookCaption: join(reply.facebook.caption, reply.facebook.callToAction),
      hashtags: reply.instagram.hashtags,
      alternatives: reply.alternatives.slice(0, 2),
    };
    return { reply, captions, checks: applyGuardrails(captions, rules) };
  };
  const first = await attempt('');
  if (first.checks.fixable.length === 0) return first;
  return attempt(
    `\n\nYour last draft had these problems, fix them: ${first.checks.fixable.join(' ')}`,
  );
}

/**
 * Writes a draft for a post marked `pending`. It only ever fills in words: the post's status is
 * untouched, so nothing can be published without a person approving it.
 */
export async function runDraft(deps: DraftDeps, postId: string): Promise<void> {
  const [post] = await deps.db.select().from(schema.posts).where(eq(schema.posts.id, postId));
  if (post?.aiStatus !== 'pending') return;

  let set: Partial<typeof schema.posts.$inferInsert>;
  try {
    const { brief, media, notes } = await context(deps, post);
    const { reply, captions, checks } = await write(deps, brief, media);
    const ai: AiNotes = {
      summary: reply.summary,
      alternatives: reply.alternatives.slice(0, 2),
      issues: [...new Set([...notes, ...reply.issues, ...checks.issues])],
    };
    set = {
      aiStatus: 'done',
      aiError: null,
      ai,
      instagramCaption: cut(captions.instagramCaption, LIMITS.instagramCaption),
      facebookCaption: cut(captions.facebookCaption, LIMITS.facebookCaption),
      hashtags: checks.hashtags,
      altText: cut(reply.instagram.altText, LIMITS.altText),
      coverText: cut(reply.instagram.coverText, 100),
    };
  } catch (err) {
    deps.log?.({
      msg: 'ai draft failed',
      postId,
      kind: err instanceof AiError ? err.kind : err instanceof Error ? err.name : 'unknown',
    });
    set = { aiStatus: 'failed', aiError: MESSAGES[err instanceof AiError ? err.kind : 'other'] };
  }

  // Only if still pending: an edit or approval made meanwhile wins over the AI.
  await deps.db.transaction(async (tx) => {
    const [now] = await tx
      .select({ aiStatus: schema.posts.aiStatus })
      .from(schema.posts)
      .where(eq(schema.posts.id, postId))
      .for('update');
    if (now?.aiStatus !== 'pending') return;
    await tx
      .update(schema.posts)
      .set({ ...set, updatedAt: new Date() })
      .where(eq(schema.posts.id, postId));
  });
}
