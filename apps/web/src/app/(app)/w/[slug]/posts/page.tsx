import type { PostSummary } from '@cap/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { PageHeader } from '@/components/PageHeader';
import { PostList } from '@/components/posts/PostList';
import { StatTiles } from '@/components/posts/StatTiles';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { workspacePath } from '@/lib/nav';
import { filterOf, filterPosts, POST_FILTERS } from '@/lib/posts';
import { recentResults } from '@/lib/results';
import { getWorkspace, serverApi } from '@/lib/server-api';
import { cn } from '@/lib/utils';

export const metadata: Metadata = { title: 'Posts · Campaign Autopost' };

/**
 * Every post of the brand in one place, with its results. The tab and search live in the URL,
 * so a filtered list can be bookmarked or sent to someone, and Back works.
 */
export default async function PostsPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ status?: string; q?: string }>;
}) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const workspace = await getWorkspace(slug);
  const posts = await serverApi<PostSummary[]>(
    `/api/workspaces/${encodeURIComponent(workspace.slug)}/posts`,
  );
  const tab = filterOf(query.status);
  const search = (query.q ?? '').slice(0, 100);
  const shown = filterPosts(posts, tab.key, search);
  const base = workspacePath(workspace.slug, 'posts');
  const hrefFor = (key: string) => {
    const qs = new URLSearchParams();
    if (key !== 'all') qs.set('status', key);
    if (search) qs.set('q', search);
    const s = qs.toString();
    return s ? `${base}?${s}` : base;
  };
  const recent = recentResults(posts, new Date());

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageHeader title="Posts" subtitle={`${workspace.name} · every post and how it did`} />
        <Button asChild size="lg">
          <Link href={workspacePath(workspace.slug, 'new')} className="no-underline">
            <span className="text-primary-foreground">New post</span>
          </Link>
        </Button>
      </div>

      <StatTiles
        label="Last 30 days"
        stats={[
          { label: 'Posted, last 30 days', value: String(recent.count), href: hrefFor('posted') },
          { label: 'People reached', value: recent.reach },
          { label: 'Likes, comments, shares, saves', value: recent.engagement },
          {
            label: 'Waiting for approval',
            value: String(posts.filter((p) => p.status === 'in_review').length),
            href: workspacePath(workspace.slug, 'review'),
          },
        ]}
      />

      <nav aria-label="Filter posts" className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
        {POST_FILTERS.map((f) => {
          const count = filterPosts(posts, f.key, search).length;
          const current = f.key === tab.key;
          return (
            <Link
              key={f.key}
              href={hrefFor(f.key)}
              aria-current={current ? 'page' : undefined}
              className={cn(
                'flex min-h-11 shrink-0 items-center gap-1.5 rounded-md px-3 text-sm font-medium no-underline',
                current
                  ? 'bg-[#EFF6FF] text-[#1D4ED8]'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              {f.label}
              <span className="text-xs">{count}</span>
            </Link>
          );
        })}
      </nav>

      {/* A plain GET form: works before the page's scripts load, and keeps the tab. */}
      <form method="get" action={base} aria-label="Search posts" className="flex flex-wrap gap-2">
        {tab.key !== 'all' ? <input type="hidden" name="status" value={tab.key} /> : null}
        <label htmlFor="post-search" className="sr-only">
          Search captions and campaigns
        </label>
        <Input
          id="post-search"
          name="q"
          type="search"
          defaultValue={search}
          placeholder="Search captions and campaigns"
          className="min-h-11 flex-[1_1_220px]"
        />
        <Button type="submit" variant="outline" className="min-h-11">
          Search
        </Button>
        {search ? (
          <Link
            href={hrefFor(tab.key).replace(/[?&]q=[^&]*/, '')}
            className="flex min-h-11 items-center text-sm"
          >
            Clear search
          </Link>
        ) : null}
      </form>

      <PostList
        slug={workspace.slug}
        title={`${tab.label} · ${shown.length} ${shown.length === 1 ? 'post' : 'posts'}`}
        posts={shown}
        empty={
          posts.length === 0 ? (
            <>
              No posts yet.{' '}
              <Link href={workspacePath(workspace.slug, 'new')}>Make the first one</Link>.
            </>
          ) : search ? (
            `No posts match “${search}”.`
          ) : (
            'No posts here.'
          )
        }
      />
    </>
  );
}
