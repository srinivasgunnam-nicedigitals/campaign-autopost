import type { Metadata } from 'next';
import { PostView } from './PostView';

export const metadata: Metadata = { title: 'Post · Campaign Autopost' };

export default async function PostPage({
  params,
}: {
  params: Promise<{ slug: string; id: string }>;
}) {
  const { slug, id } = await params;
  return <PostView slug={slug} id={id} />;
}
