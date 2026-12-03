import type { BrandProfileBody, Campaign, PostDetail } from '@cap/shared';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ApiError } from '@/lib/api';
import { getMe, getWorkspace, serverApi } from '@/lib/server-api';
import { PostEditor } from './PostEditor';

export const metadata: Metadata = { title: 'Review a post · Campaign Autopost' };

export default async function PostPage({
  params,
}: {
  params: Promise<{ slug: string; id: string }>;
}) {
  const { slug, id } = await params;
  const [me, workspace] = await Promise.all([getMe(), getWorkspace(slug)]);
  const base = `/api/workspaces/${encodeURIComponent(workspace.slug)}` as const;
  const post = await serverApi<PostDetail>(`${base}/posts/${encodeURIComponent(id)}`).catch(
    (err: unknown) => {
      // A bad or unknown id reads as "no such page".
      if (err instanceof ApiError && (err.status === 404 || err.status === 400)) notFound();
      throw err;
    },
  );
  const [campaigns, profile] = await Promise.all([
    serverApi<Campaign[]>(`${base}/campaigns`),
    serverApi<BrandProfileBody>(`${base}/brand-profile`),
  ]);
  return (
    <PostEditor
      key={post.id}
      slug={workspace.slug}
      brandName={workspace.name}
      initial={post}
      campaign={campaigns.find((c) => c.id === post.campaignId) ?? null}
      profile={profile}
      isOwner={me.isOwner}
      role={workspace.role}
    />
  );
}
