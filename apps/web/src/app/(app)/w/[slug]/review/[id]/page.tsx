import { redirect } from 'next/navigation';
import { postPath } from '@/lib/nav';

// Posts used to live under Review; links already sent in alert emails still land here.
export default async function OldPostPage({
  params,
}: {
  params: Promise<{ slug: string; id: string }>;
}) {
  const { slug, id } = await params;
  redirect(postPath(slug, id));
}
