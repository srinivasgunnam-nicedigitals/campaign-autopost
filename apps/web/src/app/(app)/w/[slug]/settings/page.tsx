import type { Metadata } from 'next';
import { ComingSoon } from '@/components/ComingSoon';
import { PageHeader } from '@/components/PageHeader';
import { getWorkspace } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Settings · Campaign Autopost' };

// Task 13 fills this in with the team and connected accounts.
export default async function SettingsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const workspace = await getWorkspace(slug);
  return (
    <>
      <PageHeader title={`Settings · ${workspace.name}`} />
      <ComingSoon>Team and connected accounts arrive in the next update.</ComingSoon>
    </>
  );
}
