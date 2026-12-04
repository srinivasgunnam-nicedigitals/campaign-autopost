import { type PostDetail, type PostSummary, toLocalInput } from '@cap/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { NewPostButton } from '@/components/NewPostButton';
import { PageHeader } from '@/components/PageHeader';
import { PostChip } from '@/components/posts/PostChip';
import { PostList } from '@/components/posts/PostList';
import { Card } from '@/components/ui/card';
import { postPath, workspacePath } from '@/lib/nav';
import { PLATFORM_LABEL, postDate, postKind, postTitle } from '@/lib/posts';
import { recentResults } from '@/lib/results';
import { getPosts, getWorkspace, serverApi } from '@/lib/server-api';
import { cn } from '@/lib/utils';
import { dayLabel, longDay, weekDays } from '@/lib/week';

export const metadata: Metadata = { title: 'Home · Campaign Autopost' };

/** The India calendar day, as yyyy-mm-dd. */
const day = (at: string | Date) => toLocalInput(at).slice(0, 10);

export default async function HomePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const workspace = await getWorkspace(slug);
  const posts = await getPosts(workspace.slug);
  const today = day(new Date());
  const scheduled = posts
    .filter((p) => p.scheduledAt)
    .sort((a, b) => (a.scheduledAt as string).localeCompare(b.scheduledAt as string));
  const on = (d: string) => scheduled.filter((p) => day(p.scheduledAt as string) === d);
  const failed = posts.filter((p) => p.status === 'failed');
  // The one due soonest is the one to look at first.
  const waiting = posts
    .filter((p) => p.status === 'in_review')
    .sort((a, b) => (a.scheduledAt ?? '9').localeCompare(b.scheduledAt ?? '9'));
  const posted = posts
    .filter((p) => p.publishedAt)
    .sort((a, b) => (b.publishedAt as string).localeCompare(a.publishedAt as string));
  const recent = recentResults(posts, new Date());
  const postedHref = `${workspacePath(workspace.slug, 'posts')}?status=posted`;

  const glance = [
    {
      label: 'Waiting for approval',
      value: String(waiting.length),
      tone: 'text-warn-foreground',
      href: workspacePath(workspace.slug, 'review'),
    },
    {
      label: 'Going out today',
      value: String(on(today).filter((p) => p.status === 'approved').length),
      tone: 'text-link',
      href: workspacePath(workspace.slug, 'calendar'),
    },
    {
      label: 'Did not go out',
      value: String(failed.length),
      tone: failed.length > 0 ? 'text-destructive' : 'text-foreground',
      href: `${workspacePath(workspace.slug, 'posts')}?status=failed`,
    },
    {
      label: 'Posted, last 30 days',
      value: String(recent.count),
      tone: 'text-foreground',
      href: postedHref,
    },
    {
      label: 'People reached, last 30 days',
      value: recent.reach,
      tone: 'text-foreground',
      href: postedHref,
    },
  ];

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <PageHeader title="Home" subtitle={`${longDay(today)} · ${workspace.name}`} />
        <NewPostButton slug={workspace.slug} />
      </div>

      <ul aria-label="At a glance" className="flex flex-wrap gap-2">
        {glance.map((g) => (
          <li key={g.label}>
            <Link
              href={g.href}
              className="flex min-h-11 items-center gap-2 rounded-full border border-input px-4 text-sm text-foreground no-underline hover:bg-muted hover:text-foreground"
            >
              <span className={cn('font-bold', g.tone)}>{g.value}</span>
              {g.label}
            </Link>
          </li>
        ))}
      </ul>

      {waiting[0] ? (
        <NeedsYou slug={workspace.slug} post={waiting[0]} total={waiting.length} />
      ) : null}

      {failed.length > 0 ? (
        <PostList slug={workspace.slug} title="Needs attention" posts={failed} empty="" />
      ) : null}

      <section aria-labelledby="week-title" className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="week-title" className="font-display text-lg font-semibold">
            This week
          </h2>
          <Link
            href={workspacePath(workspace.slug, 'calendar')}
            className="flex min-h-11 items-center text-sm font-semibold"
          >
            Open calendar
          </Link>
        </div>
        <ol className="grid grid-cols-1 gap-2 min-[1100px]:grid-cols-7">
          {weekDays(today).map((d) => (
            <li
              key={d}
              className={cn(
                'flex min-w-0 flex-col gap-2 rounded-xl bg-card p-2.5 min-[1100px]:min-h-36',
                d === today && 'shadow-[inset_0_2px_0_var(--primary)]',
                // On a phone the week is a list, so empty days only add scrolling.
                d !== today && on(d).length === 0 && 'hidden min-[1100px]:flex',
              )}
            >
              <span
                className={cn(
                  'text-[13px]',
                  d === today ? 'font-bold text-link' : 'text-muted-foreground',
                )}
              >
                {d === today ? `Today · ${dayLabel(d)}` : dayLabel(d)}
              </span>
              {on(d).map((p) => (
                <PostChip key={p.id} slug={workspace.slug} post={p} />
              ))}
            </li>
          ))}
        </ol>
        {on(today).length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing is going out today.</p>
        ) : null}
      </section>

      <PostList
        slug={workspace.slug}
        title="Recently posted"
        posts={posted.slice(0, 3)}
        empty="Nothing has gone out yet."
        footer={
          <Link
            href={workspacePath(workspace.slug, 'posts')}
            className="flex min-h-11 items-center text-sm font-semibold"
          >
            See all posts and results
          </Link>
        }
      />
    </>
  );
}

/** The first post waiting for approval, with its picture and what the AI flagged. */
async function NeedsYou({ slug, post, total }: { slug: string; post: PostSummary; total: number }) {
  // The picture and warnings are extras: without them the card still leads to the post.
  const detail = await serverApi<PostDetail>(
    `/api/workspaces/${encodeURIComponent(slug)}/posts/${encodeURIComponent(post.id)}`,
  ).catch(() => null);
  const image = detail?.media.find((m) => m.kind === 'image');
  const date = postDate(post);
  return (
    <Card aria-label="Needs you" className="flex-row flex-wrap gap-5">
      <div className="flex aspect-[4/5] w-36 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-muted text-sm text-muted-foreground">
        {image ? (
          // biome-ignore lint/performance/noImgElement: a short-lived signed link, not a site asset
          <img src={image.url} alt="" className="size-full object-cover" />
        ) : (
          postKind(post)
        )}
      </div>
      <div className="flex min-w-0 flex-[1_1_280px] flex-col items-start gap-2.5">
        <p className="text-[13px] text-muted-foreground">Needs you · 1 of {total}</p>
        <h2 className="break-words font-display text-[22px] font-semibold">
          {postTitle(post)} · {postKind(post)}
        </h2>
        <p className="text-sm text-muted-foreground">
          {post.platforms.map((p) => PLATFORM_LABEL[p]).join(' and ')} · from {post.authorName}
          {date ? ` · ${date.label.toLowerCase()} ${toLocalInput(date.at).slice(11)}` : ''}
        </p>
        {detail?.ai?.issues[0] ? (
          <p className="rounded-md bg-warn px-3 py-2.5 text-sm text-warn-foreground">
            {detail.ai.issues[0]}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-3">
          <Link
            href={`${workspacePath(slug, 'review')}?post=${post.id}`}
            className="flex min-h-11 items-center rounded-md border border-input px-4 text-sm font-semibold text-foreground no-underline hover:bg-muted hover:text-foreground"
          >
            Review {total === 1 ? 'this post' : `the ${total} waiting`}
          </Link>
          <Link href={postPath(slug, post.id)} className="flex min-h-11 items-center text-sm">
            Open the post
          </Link>
        </div>
      </div>
    </Card>
  );
}
