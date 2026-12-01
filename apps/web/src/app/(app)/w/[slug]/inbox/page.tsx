import type { Metadata } from 'next';
import { PlaceholderScreen } from '@/components/PlaceholderScreen';

export const metadata: Metadata = { title: 'WhatsApp inbox · Campaign Autopost' };

export default function InboxPage({ params }: { params: Promise<{ slug: string }> }) {
  return <PlaceholderScreen params={params} title="WhatsApp inbox" phase={5} />;
}
