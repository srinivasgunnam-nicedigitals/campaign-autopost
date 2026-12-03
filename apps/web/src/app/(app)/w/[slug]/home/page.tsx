import { type PostSummary, toLocalInput } from '@cap/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { PageHeader } from '@/components/PageHeader';
import { PostList } from '@/components/posts/PostList';
import { Button } from '@/components/ui/button';
import { workspacePath } from '@/lib/nav';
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
      {failed.length > 0 ? list('Needs attention', failed, '') : null}
      {list('Today', between(inDays(0), inDays(0)), 'Nothing is going out today.')}
      {list(
        'Waiting for approval',
        posts.filter((p) => p.status === 'in_review'),
        'Nothing is waiting.',
      )}
      {list('Next six days', between(inDays(1), inDays(6)), 'Nothing scheduled yet.')}
    </>
  );
}
