import type { PostSummary } from '@cap/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { PageHeader } from '@/components/PageHeader';
import { PostList } from '@/components/posts/PostList';
import { workspacePath } from '@/lib/nav';
import { getWorkspace, serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Review · Campaign Autopost' };

export default async function ReviewPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const workspace = await getWorkspace(slug);
  const posts = await serverApi<PostSummary[]>(
    `/api/workspaces/${encodeURIComponent(workspace.slug)}/posts`,
  );
  const list = (title: string, status: PostSummary['status'][], empty: string) => (
    <PostList
      slug={workspace.slug}
      title={title}
      empty={empty}
      posts={posts.filter((p) => status.includes(p.status))}
    />
  );
  return (
    <>
      <PageHeader title="Review" subtitle={workspace.name} />
      {list('Waiting for approval', ['in_review'], 'Nothing is waiting.')}
      {list('Drafts', ['draft'], 'No drafts.')}
      <p className="text-sm text-muted-foreground">
        Scheduled, posted and failed posts, with their results, are in{' '}
        <Link href={workspacePath(workspace.slug, 'posts')}>Posts</Link>.
      </p>
    </>
  );
}
