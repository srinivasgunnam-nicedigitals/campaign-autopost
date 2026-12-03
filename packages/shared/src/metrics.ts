/** A published post's numbers on one platform, as Meta last reported them. Null: Meta gave none. */
export interface PostMetrics {
  /** Accounts that saw it. */
  reach: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  /** Instagram only. */
  saves: number | null;
  /** Facebook only: clicks anywhere on the post. */
  clicks: number | null;
}

const KEYS = ['reach', 'likes', 'comments', 'shares', 'saves', 'clicks'] as const;

/** Adds platforms together. A number stays null only where no platform reported it. */
export function sumMetrics(list: (PostMetrics | null)[]): PostMetrics | null {
  const present = list.filter((m): m is PostMetrics => m !== null);
  if (present.length === 0) return null;
  const out = {} as PostMetrics;
  for (const key of KEYS) {
    const values = present.map((m) => m[key]).filter((v): v is number => v !== null);
    out[key] = values.length === 0 ? null : values.reduce((a, b) => a + b, 0);
  }
  return out;
}

/** People acting on the post: likes, comments, shares and saves. */
export const engagement = (m: PostMetrics): number =>
  (m.likes ?? 0) + (m.comments ?? 0) + (m.shares ?? 0) + (m.saves ?? 0);
