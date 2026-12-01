import type { Metadata } from 'next';
import { InviteForm } from '@/components/auth/InviteForm';

// The token is a one-time secret: never prerender or cache anything for it.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Accept invite · Campaign Autopost' };

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <InviteForm token={token} />;
}
