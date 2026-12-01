import type { WorkspaceSummary } from '@cap/shared';
import type { ReactNode } from 'react';
import { Sidebar } from '@/components/Sidebar';
import { getMe } from '@/lib/server-api';

type Brand = Pick<WorkspaceSummary, 'name' | 'slug'>;

/**
 * The signed-in shell: the menu beside (or, on a phone, above) the page. Brand pages pass their
 * brand; the Owner tools page passes null, since it sits above every brand.
 */
export async function AppShell({
  current,
  children,
}: {
  current: Brand | null;
  children: ReactNode;
}) {
  const me = await getMe();
  const brands = me.workspaces.map(({ name, slug }) => ({ name, slug }));

  return (
    <div className="flex min-h-dvh flex-col bg-background min-[820px]:flex-row">
      <Sidebar current={current} brands={brands} email={me.email} isOwner={me.isOwner} />
      <main className="flex w-full min-w-0 max-w-[1100px] flex-1 flex-col gap-6 px-4 py-6 min-[820px]:px-10 min-[820px]:py-8">
        {children}
      </main>
    </div>
  );
}
