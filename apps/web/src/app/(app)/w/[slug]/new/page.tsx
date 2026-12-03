import type { Campaign } from '@cap/shared';
import type { Metadata } from 'next';
import { PageHeader } from '@/components/PageHeader';
import { getWorkspace, serverApi } from '@/lib/server-api';
import { NewPostForm } from './NewPostForm';

export const metadata: Metadata = { title: 'New post · Campaign Autopost' };

export default async function NewPostPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const workspace = await getWorkspace(slug);
  const base = `/api/workspaces/${encodeURIComponent(workspace.slug)}` as const;
  const [campaigns, ai] = await Promise.all([
    serverApi<Campaign[]>(`${base}/campaigns`),
    serverApi<{ enabled: boolean }>(`${base}/ai`),
  ]);
  return (
    <>
      <PageHeader title="New post" subtitle={workspace.name} />
      <NewPostForm slug={workspace.slug} campaigns={campaigns} aiEnabled={ai.enabled} />
    </>
  );
}
