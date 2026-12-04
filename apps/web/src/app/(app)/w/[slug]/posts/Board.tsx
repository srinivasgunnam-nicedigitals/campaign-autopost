import { formatDateTime, type PostSummary } from '@cap/shared';
import Link from 'next/link';
import { postPath } from '@/lib/nav';
import { metricsLine, POST_FILTERS, postDate, postKind, postTitle } from '@/lib/posts';
import { cn } from '@/lib/utils';

const EDGE: Record<string, string> = {
  waiting: 'border-warn-foreground/30',
  failed: 'border-destructive/30',
};

function line(p: PostSummary) {
  if (p.status === 'published') {
    return p.metrics ? metricsLine(p.metrics) : 'Results appear a few hours after posting.';
  }
  const date = postDate(p);
  if (!date) return 'No time yet';
  return `${p.status === 'failed' ? 'Was due' : date.label} ${formatDateTime(date.at)}`;
}

/** One column per stage a post goes through; they stack on narrow screens. */
export function Board({ slug, posts }: { slug: string; posts: PostSummary[] }) {
  return (
    <section aria-labelledby="board-title" className="flex min-w-0 flex-col gap-3">
      <div className="grid grid-cols-1 items-start gap-3 min-[640px]:grid-cols-2 min-[1100px]:grid-cols-5">
        {POST_FILTERS.slice(1).map((column) => {
          const items = posts.filter((p) =>
            (column.statuses as readonly string[] | null)?.includes(p.status),
          );
          return (
            <section
              key={column.key}
              aria-label={column.label}
              className={cn(
                'flex min-w-0 flex-col gap-2 rounded-xl border border-border bg-field p-2.5',
                items.length > 0 && EDGE[column.key],
              )}
            >
              <h3 className="flex justify-between gap-2 text-sm font-semibold">
                <span>{column.label}</span>
                <span className="text-muted-foreground">{items.length}</span>
              </h3>
              {items.length === 0 ? (
                <p className="text-[13px] text-muted-foreground">None</p>
              ) : null}
              <ul className="flex flex-col gap-2 empty:hidden">
                {items.map((p) => (
                  <li key={p.id}>
                    <Link
                      href={postPath(slug, p.id)}
                      className="flex min-h-11 flex-col gap-1 rounded-md border border-border bg-card p-3 text-foreground no-underline hover:bg-muted hover:text-foreground"
                    >
                      <span className="break-words text-sm font-semibold">
                        {postTitle(p)} · {postKind(p)}
                      </span>
                      <span className="text-xs text-muted-foreground">{line(p)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </section>
  );
}
