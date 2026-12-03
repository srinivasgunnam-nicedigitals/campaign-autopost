import { type PostSummary, toLocalInput } from '@cap/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { PageHeader } from '@/components/PageHeader';
import { PostList } from '@/components/posts/PostList';
import { StatTiles } from '@/components/posts/StatTiles';
import { Button } from '@/components/ui/button';
import { workspacePath } from '@/lib/nav';
import { recentResults } from '@/lib/results';
import { getWorkspace, serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Home · Campaign Autopost' };

/** The India calendar day, as yyyy-mm-dd. */
const day = (at: string | Date) => toLocalInput(at).slice(0, 10);
const inDays = (n: number) => day(new Date(Date.now() + n * 86_400_000));

export default async function HomePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const workspace = await getWorkspace(slug);
  const posts = await serverApi<PostSummary[]>(
    `/api/workspaces/${encodeURIComponent(workspace.slug)}/posts`,
  );
  const scheduled = posts
    .filter((p) => p.scheduledAt && p.status !== 'failed')
    .sort((a, b) => (a.scheduledAt as string).localeCompare(b.scheduledAt as string));
  const between = (from: string, to: string) =>
    scheduled.filter((p) => {
      const d = day(p.scheduledAt as string);
      return d >= from && d <= to;
    });
  const failed = posts.filter((p) => p.status === 'failed');
  const waiting = posts.filter((p) => p.status === 'in_review');
  const posted = posts
    .filter((p) => p.publishedAt)
    .sort((a, b) => (b.publishedAt as string).localeCompare(a.publishedAt as string));
  const recent = recentResults(posts, new Date());
  const list = (title: string, items: PostSummary[], empty: string) => (
    <PostList slug={workspace.slug} title={title} posts={items} empty={empty} />
  );
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageHeader title="Home" subtitle={workspace.name} />
        <Button asChild size="lg">
          <Link href={workspacePath(workspace.slug, 'new')} className="no-underline">
            <span className="text-primary-foreground">New post</span>
          </Link>
        </Button>
      </div>
      <StatTiles
        label="At a glance"
        stats={[
          {
            label: 'Waiting for approval',
            value: String(waiting.length),
            href: workspacePath(workspace.slug, 'review'),
          },
          {
            label: 'Scheduled',
            value: String(posts.filter((p) => p.status === 'approved').length),
            href: workspacePath(workspace.slug, 'calendar'),
          },
          {
            label: 'Posted, last 30 days',
            value: String(recent.count),
            href: `${workspacePath(workspace.slug, 'posts')}?status=posted`,
          },
          {
            label: 'People reached, last 30 days',
            value: recent.reach,
            href: `${workspacePath(workspace.slug, 'posts')}?status=posted`,
          },
        ]}
      />
      {failed.length > 0 ? list('Needs attention', failed, '') : null}
      {list('Today', between(inDays(0), inDays(0)), 'Nothing is going out today.')}
      {list('Waiting for approval', waiting, 'Nothing is waiting.')}
      {list('Next six days', between(inDays(1), inDays(6)), 'Nothing scheduled yet.')}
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
