import type { Metadata } from 'next';
import { PlaceholderScreen } from '@/components/PlaceholderScreen';

export const metadata: Metadata = { title: 'New post · Campaign Autopost' };

export default function NewPostPage({ params }: { params: Promise<{ slug: string }> }) {
  return <PlaceholderScreen params={params} title="New post" phase={2} />;
}
