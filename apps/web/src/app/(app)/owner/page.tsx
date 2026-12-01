import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { PageHeader } from '@/components/PageHeader';
import { ApiError } from '@/lib/api';
import { getMe, serverApi } from '@/lib/server-api';
import type { ConnectionStatus, DiscoveredAsset } from '@/lib/settings';
import { AssignAccounts } from './AssignAccounts';
import { ConnectMeta } from './ConnectMeta';
import { InviteOwner } from './InviteOwner';
import { NewBrand } from './NewBrand';

export const metadata: Metadata = { title: 'Owner tools · Campaign Autopost' };

// Above every brand, so it has no brand in its shell. Anyone but an Owner gets the 404 page (the
// API refuses them every one of these calls anyway).
export default async function OwnerPage() {
  const me = await getMe();
  if (!me.isOwner) notFound();

  const connection = await serverApi<ConnectionStatus>('/api/meta/connection');
  let assets: DiscoveredAsset[] = [];
  let loadError: string | null = null;
  if (connection.connected) {
    try {
      // Discovery asks Meta live; if Meta is down, the rest of the page still works.
      assets = await serverApi<DiscoveredAsset[]>('/api/meta/assets');
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
      loadError = err.message;
    }
  }
  const brands = me.workspaces.map(({ name, slug }) => ({ name, slug }));

  return (
    <AppShell current={null}>
      <PageHeader title="Owner tools" subtitle="These apply to every brand." />
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,320px),1fr))] items-start gap-5">
        <NewBrand />
        <ConnectMeta initial={connection} />
      </div>
      {connection.connected ? (
        <AssignAccounts assets={assets} loadError={loadError} brands={brands} />
      ) : null}
      <InviteOwner />
    </AppShell>
  );
}
