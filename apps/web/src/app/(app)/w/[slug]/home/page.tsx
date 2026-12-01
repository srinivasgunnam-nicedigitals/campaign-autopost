import type { Metadata } from 'next';
import { PlaceholderScreen } from '@/components/PlaceholderScreen';

export const metadata: Metadata = { title: 'Home · Campaign Autopost' };

export default function HomePage({ params }: { params: Promise<{ slug: string }> }) {
  return <PlaceholderScreen params={params} title="Home" phase={3} />;
}
