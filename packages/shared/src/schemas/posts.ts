import { z } from 'zod';
import { LIMITS } from '../limits.js';
import type { PostMetrics } from '../metrics.js';

export const POST_PLATFORMS = ['instagram', 'facebook'] as const;
export type PostPlatform = (typeof POST_PLATFORMS)[number];
export type PostStatus = 'draft' | 'in_review' | 'approved' | 'published' | 'failed';
export type TargetStatus = 'pending' | 'publishing' | 'published' | 'failed';

const line = (max: number) => z.string().trim().max(max);
const list = (max: number, each: number) => z.array(z.string().trim().min(1).max(each)).max(max);

export const BrandProfileBody = z.object({
  voice: line(2000),
  bannedWords: list(100, 60),
  brandHashtags: list(LIMITS.hashtags, 60),
  bestPosts: list(10, 2200),
});
export type BrandProfileBody = z.infer<typeof BrandProfileBody>;

export const CampaignBody = z.object({
  name: z.string().trim().min(1).max(80),
  goal: line(300),
  offer: line(300),
  audience: line(300),
  cta: line(150),
  link: z.union([z.literal(''), z.url({ protocol: /^https?$/ }).max(500)]),
  hashtags: list(LIMITS.hashtags, 60),
});
export type CampaignBody = z.infer<typeof CampaignBody>;

const platforms = z
  .array(z.enum(POST_PLATFORMS))
  .min(1)
  .transform((p) => [...new Set(p)]);

export const CreatePostBody = z.object({
  campaignId: z.uuid().nullable(),
  note: line(1000),
  platforms,
});
export type CreatePostBody = z.infer<typeof CreatePostBody>;

export const UpdatePostBody = z.object({
  campaignId: z.uuid().nullable().optional(),
  note: line(1000).optional(),
  platforms: platforms.optional(),
  instagramCaption: line(LIMITS.instagramCaption).optional(),
  facebookCaption: line(LIMITS.facebookCaption).optional(),
  hashtags: list(LIMITS.hashtags, 60).optional(),
  altText: line(LIMITS.altText).optional(),
  coverText: line(100).optional(),
});
export type UpdatePostBody = z.infer<typeof UpdatePostBody>;

export const ScheduleBody = z.object({ scheduledAt: z.iso.datetime({ offset: true }) });
export const SendBackBody = z.object({ note: z.string().trim().min(1).max(500) });

/** What the AI saw and suggested; shown to the approver, never published by itself. */
export interface AiNotes {
  summary: string;
  alternatives: string[];
  issues: string[];
}

export interface PostMediaView {
  id: string;
  kind: 'image' | 'video';
  url: string;
}
export interface PostTargetView {
  platform: PostPlatform;
  status: TargetStatus;
  error: string | null;
  publishedAt: string | null;
  /** The post on Facebook or Instagram, once known. */
  permalink: string | null;
  metrics: PostMetrics | null;
  metricsAt: string | null;
}
export interface PostSummary {
  id: string;
  status: PostStatus;
  campaignName: string | null;
  platforms: PostPlatform[];
  caption: string;
  scheduledAt: string | null;
  authorName: string;
  mediaKind: 'image' | 'video' | 'carousel' | null;
  sendBackNote: string | null;
  /** When the first platform had it; null until then. */
  publishedAt: string | null;
  /** Every platform's numbers added together; null until Meta has reported any. */
  metrics: PostMetrics | null;
}
export interface PostDetail extends PostSummary {
  campaignId: string | null;
  note: string;
  instagramCaption: string;
  facebookCaption: string;
  hashtags: string[];
  altText: string;
  coverText: string;
  aiStatus: 'idle' | 'pending' | 'done' | 'failed';
  aiError: string | null;
  aiEnabled: boolean;
  ai: AiNotes | null;
  media: PostMediaView[];
  targets: PostTargetView[];
  canApprove: boolean;
  /** Sent back with an approval, so nobody approves words they have not seen. */
  updatedAt: string;
}
export interface Campaign extends CampaignBody {
  id: string;
}
