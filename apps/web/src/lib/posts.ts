import type { PostMetrics, PostStatus, PostSummary } from '@cap/shared';

export const STATUS_LABEL: Record<PostStatus, string> = {
  draft: 'Draft',
  in_review: 'Waiting for approval',
  approved: 'Scheduled',
  published: 'Posted',
  failed: 'Did not go out',
};

export const STATUS_CLASS: Record<PostStatus, string> = {
  draft: 'bg-muted text-muted-foreground',
  in_review: 'bg-warn text-warn-foreground',
  approved: 'bg-info text-info-foreground',
  published: 'bg-ok text-ok-foreground',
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

/** The Posts screen's tabs, one per stage a post goes through. */
export const POST_FILTERS = [
  { key: 'all', label: 'All', statuses: null },
  { key: 'drafts', label: 'Drafts', statuses: ['draft'] },
  { key: 'waiting', label: 'Waiting for approval', statuses: ['in_review'] },
  { key: 'scheduled', label: 'Scheduled', statuses: ['approved'] },
  { key: 'posted', label: 'Posted', statuses: ['published'] },
  { key: 'failed', label: 'Did not go out', statuses: ['failed'] },
] as const satisfies readonly {
  key: string;
  label: string;
  statuses: readonly PostStatus[] | null;
}[];
export type PostFilter = (typeof POST_FILTERS)[number]['key'];

export const filterOf = (key: string | undefined) =>
  POST_FILTERS.find((f) => f.key === key) ?? POST_FILTERS[0];

/** Posts in a tab, narrowed to those whose caption or campaign mentions `query`. */
export function filterPosts(posts: PostSummary[], key: string, query: string): PostSummary[] {
  const { statuses } = filterOf(key);
  const q = query.trim().toLowerCase();
  return posts.filter(
    (p) =>
      (statuses === null || (statuses as readonly PostStatus[]).includes(p.status)) &&
      (q === '' || `${p.caption}\n${p.campaignName ?? ''}`.toLowerCase().includes(q)),
  );
}

/** The date worth showing for a post: when it went out, else when it is due. */
export function postDate(p: PostSummary): { label: string; at: string } | null {
  if (p.publishedAt) return { label: 'Posted', at: p.publishedAt };
  if (p.scheduledAt) return { label: 'Goes out', at: p.scheduledAt };
  return null;
}

const COUNT = new Intl.NumberFormat('en-IN');
export const formatCount = (n: number) => COUNT.format(n);

/** "1,200 reached · 45 likes · 3 comments", leaving out what Meta did not report. */
export function metricsLine(m: PostMetrics): string {
  const parts: string[] = [];
  const add = (n: number | null, one: string, many: string) => {
    if (n !== null) parts.push(`${formatCount(n)} ${n === 1 ? one : many}`);
  };
  add(m.reach, 'reached', 'reached');
  add(m.likes, 'like', 'likes');
  add(m.comments, 'comment', 'comments');
  add(m.shares, 'share', 'shares');
  add(m.saves, 'save', 'saves');
  add(m.clicks, 'click', 'clicks');
  return parts.join(' · ');
}

export const SHORT_STATUS: Record<PostStatus, string> = {
  draft: 'Draft',
  in_review: 'Needs approval',
  approved: 'Scheduled',
  published: 'Posted',
  failed: "Didn't go out",
};

// Waiting posts are outlined, not filled: they are not going anywhere yet. The states also differ
// in their words, so colour is never the only signal.
export const CHIP_CLASS: Record<PostStatus, string> = {
  draft: 'bg-muted',
  in_review:
    'border border-dashed border-warn-foreground/50 [&>span:first-child]:text-warn-foreground',
  approved: 'bg-info [&>span:first-child]:text-link',
  published: 'bg-ok [&>span:first-child]:text-ok-foreground',
  failed: 'bg-destructive-soft [&>span:first-child]:text-destructive',
};
