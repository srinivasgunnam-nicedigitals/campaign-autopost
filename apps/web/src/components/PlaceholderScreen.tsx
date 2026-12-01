import { ComingSoon } from '@/components/ComingSoon';
import { PageHeader } from '@/components/PageHeader';
import { getWorkspace } from '@/lib/server-api';

/** A brand screen that a later phase builds: its real title inside the real shell. */
export async function PlaceholderScreen({
  params,
  title,
  phase,
}: {
  params: Promise<{ slug: string }>;
  title: string;
  phase: number;
}) {
  const { slug } = await params;
  const workspace = await getWorkspace(slug);
  return (
    <>
      <PageHeader title={title} subtitle={workspace.name} />
      <ComingSoon>This screen arrives in Phase {phase}</ComingSoon>
    </>
  );
}
