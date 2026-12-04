import type { PeopleList } from '@cap/shared';
import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { PageHeader } from '@/components/PageHeader';
import { LAST_BRAND_COOKIE, pickLastBrand } from '@/lib/last-brand';
import { getMe, serverApi } from '@/lib/server-api';
import { People } from './PeopleList';

export const metadata: Metadata = { title: 'People · Campaign Autopost' };

// Above every brand, like Owner tools. Anyone but an Owner gets the 404 page.
export default async function PeoplePage() {
  const me = await getMe();
  if (!me.isOwner) notFound();
  const list = await serverApi<PeopleList>('/api/people');
  return (
    <AppShell
      current={pickLastBrand(me.workspaces, (await cookies()).get(LAST_BRAND_COOKIE)?.value)}
    >
      <PageHeader title="People" subtitle="Who can use this, and which brands they get." />
      <People list={list} />
    </AppShell>
  );
}
