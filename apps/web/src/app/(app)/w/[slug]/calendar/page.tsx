import type { Metadata } from 'next';
import { PlaceholderScreen } from '@/components/PlaceholderScreen';

export const metadata: Metadata = { title: 'Calendar · Campaign Autopost' };

export default function CalendarPage({ params }: { params: Promise<{ slug: string }> }) {
  return <PlaceholderScreen params={params} title="Calendar" phase={3} />;
}
