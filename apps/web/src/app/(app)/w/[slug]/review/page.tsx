import type { Metadata } from 'next';
import { PlaceholderScreen } from '@/components/PlaceholderScreen';

export const metadata: Metadata = { title: 'Review · Campaign Autopost' };

export default function ReviewPage({ params }: { params: Promise<{ slug: string }> }) {
  return <PlaceholderScreen params={params} title="Review" phase={2} />;
}
