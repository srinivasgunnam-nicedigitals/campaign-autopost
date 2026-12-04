import { formatDateTime, type PostSummary } from '@cap/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { PageHeader } from '@/components/PageHeader';
import { Card } from '@/components/ui/card';
import { workspacePath } from '@/lib/nav';
import { postDate, postKind, postTitle } from '@/lib/posts';
import { getPosts, getWorkspace } from '@/lib/server-api';
import { cn } from '@/lib/utils';
import { PostView } from '../posts/[id]/PostView';

export const metadata: Metadata = { title: 'Review · Campaign Autopost' };

/**
 * One post at a time: the queue on the left, the post being decided beside it. `?post=` keeps the
 * chosen one on screen after it is approved and has left the queue.
 */
export default async function ReviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ post?: string }>;
}) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const workspace = await getWorkspace(slug);
  const posts = await getPosts(workspace.slug);
  const waiting = posts
    .filter((p) => p.status === 'in_review')
    .sort((a, b) => (a.scheduledAt ?? '9').localeCompare(b.scheduledAt ?? '9'));
  const drafts = posts.filter((p) => p.status === 'draft');
  const selected = posts.find((p) => p.id === query.post) ?? waiting[0] ?? drafts[0];
  const next = waiting.find((p) => p.id !== selected?.id);
  const href = (p: PostSummary) => `${workspacePath(workspace.slug, 'review')}?post=${p.id}`;

  const queue = (title: string, items: PostSummary[], empty: string) => (
    <section aria-label={title} className="flex flex-col gap-1.5">
      <h2 className="text-sm font-semibold text-muted-foreground">
        {title} · {items.length}
      </h2>
      {items.length === 0 ? <p className="text-sm text-muted-foreground">{empty}</p> : null}
      <ul className="flex flex-col gap-1">
        {items.map((p) => {
          const date = postDate(p);
          return (
            <li key={p.id}>
              <Link
                href={href(p)}
                aria-current={p.id === selected?.id ? 'true' : undefined}
                className={cn(
                  'flex min-h-14 flex-col justify-center rounded-xl px-3 py-2 text-sm text-foreground no-underline hover:bg-muted hover:text-foreground',
                  p.id === selected?.id && 'bg-info shadow-[inset_0_0_0_1px_var(--primary)]',
                )}
              >
                <span className="line-clamp-2 break-words font-semibold">{postTitle(p)}</span>
                <span className="truncate text-xs text-muted-foreground">
                  {p.authorName} · {postKind(p)}
                  {date ? ` · ${formatDateTime(date.at)}` : ''}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );

  return (
    <div className="flex flex-wrap items-start gap-6">
      <div className="flex w-full min-w-0 flex-col gap-5 min-[1100px]:w-72">
        <PageHeader title="Review" subtitle={workspace.name} />
        {queue('Waiting for approval', waiting, 'Nothing is waiting.')}
        {queue('Drafts', drafts, 'No drafts.')}
        <p className="text-sm text-muted-foreground">
          Scheduled, posted and failed posts are in{' '}
          <Link href={workspacePath(workspace.slug, 'posts')}>Posts</Link>.
        </p>
      </div>
      <div className="flex min-w-0 flex-[1_1_520px] flex-col gap-5">
        {selected ? (
          <>
            <PostView slug={workspace.slug} id={selected.id} review />
            {next ? (
              <Link href={href(next)} className="flex min-h-11 w-fit items-center font-semibold">
                Next waiting post →
              </Link>
            ) : null}
          </>
        ) : (
          <Card className="text-sm text-muted-foreground">
            <p>Nothing to review. Posts show up here once someone sends them for approval.</p>
          </Card>
        )}
      </div>
    </div>
  );
}
