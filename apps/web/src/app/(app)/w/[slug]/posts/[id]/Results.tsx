import {
  formatDateTime,
  METRICS,
  type PostDetail,
  type PostMetrics,
  sumMetrics,
} from '@cap/shared';
import { Card } from '@/components/ui/card';
import { formatCount, PLATFORM_LABEL } from '@/lib/posts';

const ROWS: { key: keyof PostMetrics; label: string }[] = [
  { key: 'reach', label: 'Reached' },
  { key: 'likes', label: 'Likes' },
  { key: 'comments', label: 'Comments' },
  { key: 'shares', label: 'Shares' },
  { key: 'saves', label: 'Saves' },
  { key: 'clicks', label: 'Clicks' },
];

/** How a posted post did, one block per platform that has it. */
export function Results({ targets }: { targets: PostDetail['targets'] }) {
  const posted = targets.filter((t) => t.status === 'published');
  if (posted.length === 0) return null;
  const total = posted.length > 1 ? sumMetrics(posted.map((t) => t.metrics)) : null;
  return (
    <Card aria-labelledby="results-title" className="gap-4 px-6 py-5">
      <h2 id="results-title" className="text-base font-semibold">
        Results
      </h2>
      {total ? (
        <dl className="grid grid-cols-[repeat(auto-fit,minmax(110px,1fr))] gap-px overflow-hidden rounded-xl border border-border bg-border">
          {ROWS.filter(({ key }) => total[key] !== null).map(({ key, label }) => (
            <div key={key} className="flex flex-col bg-field px-4 py-3">
              <dt className="text-[13px] text-muted-foreground">{label}, both</dt>
              <dd className="font-display text-2xl font-semibold">
                {formatCount(total[key] as number)}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
      <div className="flex flex-wrap gap-6">
        {posted.map((t) => {
          const name = PLATFORM_LABEL[t.platform];
          const shown = t.metrics
            ? ROWS.filter(({ key }) => (t.metrics as PostMetrics)[key] !== null)
            : [];
          return (
            <section
              key={t.platform}
              aria-label={`${name} results`}
              className="flex min-w-0 flex-[1_1_260px] flex-col gap-2"
            >
              <div className="flex min-h-11 flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold">{name}</h3>
                {t.permalink ? (
                  <a
                    href={t.permalink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex min-h-11 items-center text-sm"
                  >
                    Open on {name}
                  </a>
                ) : null}
              </div>
              {t.publishedAt ? (
                <p className="text-sm text-muted-foreground">
                  Posted {formatDateTime(t.publishedAt)}
                </p>
              ) : null}
              {shown.length > 0 ? (
                <dl className="grid grid-cols-3 gap-3">
                  {shown.map(({ key, label }) => (
                    <div key={key} className="flex flex-col">
                      <dt className="text-[13px] text-muted-foreground">{label}</dt>
                      <dd className="text-xl font-bold">
                        {formatCount((t.metrics as PostMetrics)[key] as number)}
                      </dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <p className="text-sm text-muted-foreground">
                  {t.metricsAt
                    ? "Meta hasn't shared numbers for this yet. We'll try again soon."
                    : 'Results appear a few hours after posting.'}
                </p>
              )}
              {t.metricsAt && shown.length > 0 ? (
                <p className="text-xs text-muted-foreground">
                  Updated {formatDateTime(t.metricsAt)}. Read from Meta every{' '}
                  {METRICS.refreshEveryHours} hours for {METRICS.forDays} days.
                </p>
              ) : null}
            </section>
          );
        })}
      </div>
    </Card>
  );
}
