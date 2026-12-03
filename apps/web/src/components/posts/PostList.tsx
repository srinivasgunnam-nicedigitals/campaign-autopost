import { formatDateTime, type PostSummary } from '@cap/shared';
import Link from 'next/link';
import { Card } from '@/components/ui/card';
import { workspacePath } from '@/lib/nav';
import { PLATFORM_LABEL, postKind, postTitle, STATUS_CLASS, STATUS_LABEL } from '@/lib/posts';
import { cn } from '@/lib/utils';

export function PostList({
  slug,
  title,
  posts,
  empty,
}: {
  slug: string;
  title: string;
  posts: PostSummary[];
  empty: string;
}) {
  return (
    <Card className="gap-2 px-6 py-5">
      <h2 className="text-base font-semibold">{title}</h2>
      {posts.length === 0 ? <p className="text-sm text-muted-foreground">{empty}</p> : null}
      <ul className="flex flex-col divide-y divide-border">
        {posts.map((p) => (
          <li key={p.id}>
            <Link
              href={`${workspacePath(slug, 'review')}/${p.id}`}
              className="flex min-h-14 flex-wrap items-center justify-between gap-2 py-3 text-sm text-foreground no-underline hover:bg-muted"
            >
              <span className="flex min-w-0 flex-col">
                <span className="truncate font-semibold">
                  {postTitle(p)} · {postKind(p)}
                </span>
                <span className="text-muted-foreground">
                  {p.platforms.map((x) => PLATFORM_LABEL[x]).join(' and ')} · {p.authorName}
                  {p.scheduledAt ? ` · ${formatDateTime(p.scheduledAt)}` : ''}
                </span>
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
        ))}
      </ul>
    </Card>
  );
}
