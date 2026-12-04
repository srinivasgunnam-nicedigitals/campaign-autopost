import { formatDateTime, type PostSummary } from '@cap/shared';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Card } from '@/components/ui/card';
import { postPath } from '@/lib/nav';
import {
  metricsLine,
  PLATFORM_LABEL,
  postDate,
  postKind,
  postTitle,
  STATUS_CLASS,
  STATUS_LABEL,
} from '@/lib/posts';
import { cn } from '@/lib/utils';

/** A titled list of posts; each row opens the post. `footer` holds a link onward. */
export function PostList({
  slug,
  title,
  posts,
  empty,
  footer,
}: {
  slug: string;
  title?: string;
  posts: PostSummary[];
  empty: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <Card className="gap-2 px-6 py-5">
      {title ? <h2 className="font-display text-lg font-semibold">{title}</h2> : null}
      {posts.length === 0 ? <p className="text-sm text-muted-foreground">{empty}</p> : null}
      <ul className="flex flex-col divide-y divide-border">
        {posts.map((p) => {
          const date = postDate(p);
          return (
            <li key={p.id}>
              <Link
                href={postPath(slug, p.id)}
                className="flex min-h-14 flex-wrap items-center justify-between gap-2 py-3 text-sm text-foreground no-underline hover:bg-muted"
              >
                <span className="flex min-w-0 flex-[1_1_240px] flex-col">
                  <span className="truncate font-semibold">
                    {postTitle(p)} · {postKind(p)}
                  </span>
                  <span className="text-muted-foreground">
                    {p.platforms.map((x) => PLATFORM_LABEL[x]).join(' and ')} · {p.authorName}
                    {date ? ` · ${date.label} ${formatDateTime(date.at)}` : ''}
                  </span>
                  {p.status === 'published' ? (
                    <span className="text-foreground">
                      {p.metrics
                        ? metricsLine(p.metrics)
                        : 'Results appear a few hours after posting.'}
                    </span>
                  ) : null}
                </span>
                <span
                  className={cn(
                    'rounded-full px-3 py-1 text-xs font-semibold',
                    STATUS_CLASS[p.status],
                  )}
                >
                  {STATUS_LABEL[p.status]}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      {footer ? <div className="border-t border-border pt-2">{footer}</div> : null}
    </Card>
  );
}
