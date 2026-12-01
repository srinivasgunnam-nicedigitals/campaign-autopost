import type { ReactNode } from 'react';
import { Sidebar } from '@/components/Sidebar';
import { getMe, getWorkspace } from '@/lib/server-api';

// The brand's shell. getWorkspace sends an unknown slug, or a brand this person is not in, to the
// 404 page before any of the shell renders.
export default async function WorkspaceLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const [me, workspace] = await Promise.all([getMe(), getWorkspace(slug)]);
  const brands = me.workspaces.map(({ name, slug }) => ({ name, slug }));

  return (
    <div className="flex min-h-dvh flex-col bg-background min-[820px]:flex-row">
      <Sidebar
        current={{ name: workspace.name, slug: workspace.slug }}
        brands={brands}
        email={me.email}
      />
      <main className="flex w-full min-w-0 max-w-[1100px] flex-1 flex-col gap-6 px-4 py-6 min-[820px]:px-10 min-[820px]:py-8">
        {children}
      </main>
    </div>
  );
}
