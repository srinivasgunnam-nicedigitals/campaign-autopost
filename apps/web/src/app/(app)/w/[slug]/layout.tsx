import type { ReactNode } from 'react';
import { AppShell } from '@/components/AppShell';
import { getWorkspace } from '@/lib/server-api';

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
  const workspace = await getWorkspace(slug);
  return <AppShell current={{ name: workspace.name, slug: workspace.slug }}>{children}</AppShell>;
}
