import { engagement, METRICS, type PostSummary, sumMetrics } from '@cap/shared';
import { formatCount } from './posts';

/** Posts that went out in the last `days`, and their numbers added up. */
export function recentResults(posts: PostSummary[], now: Date, days: number = METRICS.forDays) {
  const since = now.getTime() - days * 86_400_000;
  const recent = posts.filter((p) => p.publishedAt && Date.parse(p.publishedAt) >= since);
  const total = sumMetrics(recent.map((p) => p.metrics));
  return {
    count: recent.length,
    reach: total?.reach == null ? '—' : formatCount(total.reach),
    engagement: total ? formatCount(engagement(total)) : '—',
  };
}
