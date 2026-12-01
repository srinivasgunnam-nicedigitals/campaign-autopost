import { redirect } from 'next/navigation';
import { workspacePath } from '@/lib/nav';
import { getWorkspace } from '@/lib/server-api';

// A bare /w/<slug> opens the brand's Home (after the same membership check as every brand page).
export default async function WorkspaceIndex({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const workspace = await getWorkspace(slug);
  redirect(workspacePath(workspace.slug));
}
