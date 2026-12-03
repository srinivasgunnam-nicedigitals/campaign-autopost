import type { PostStatus, PostSummary } from '@cap/shared';

export const STATUS_LABEL: Record<PostStatus, string> = {
  draft: 'Draft',
  in_review: 'Waiting for approval',
  approved: 'Scheduled',
  published: 'Posted',
  failed: 'Did not go out',
};

export const STATUS_CLASS: Record<PostStatus, string> = {
  draft: 'bg-muted text-muted-foreground',
  in_review: 'bg-[#FEF3C7] text-[#92400E]',
  approved: 'bg-[#DBEAFE] text-[#1D4ED8]',
  published: 'bg-[#DCFCE7] text-[#166534]',
  failed: 'bg-destructive-soft text-destructive',
};

export const PLATFORM_LABEL = { instagram: 'Instagram', facebook: 'Facebook' } as const;

export const postTitle = (p: PostSummary) =>
  p.campaignName ?? (p.caption.split('\n')[0]?.slice(0, 60) || 'Untitled post');

export const postKind = (p: PostSummary) =>
  p.mediaKind === 'video' ? 'Reel' : p.mediaKind === 'carousel' ? 'Carousel' : 'Photo';

/** Splits what someone typed into a list, one entry per comma or line. */
export const toList = (text: string) =>
  text
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter(Boolean);

export const toHashtags = (text: string) => text.split(/[\s,]+/).filter(Boolean);
