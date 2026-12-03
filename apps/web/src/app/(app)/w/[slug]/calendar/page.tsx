import { can, type PostSummary, toLocalInput } from '@cap/shared';
import type { Metadata } from 'next';
import { PageHeader } from '@/components/PageHeader';
import { getMe, getWorkspace, serverApi } from '@/lib/server-api';
import { MonthGrid } from './MonthGrid';

export const metadata: Metadata = { title: 'Calendar · Campaign Autopost' };

export default async function CalendarPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ month?: string }>;
}) {
  const [{ slug }, { month }] = await Promise.all([params, searchParams]);
  const [me, workspace] = await Promise.all([getMe(), getWorkspace(slug)]);
  const posts = await serverApi<PostSummary[]>(
    `/api/workspaces/${encodeURIComponent(workspace.slug)}/posts`,
  );
  const today = toLocalInput(new Date()).slice(0, 10);
  const shown = /^\d{4}-(0[1-9]|1[0-2])$/.test(month ?? '') ? (month as string) : today.slice(0, 7);
  return (
    <>
      <PageHeader title="Calendar" subtitle={workspace.name} />
      <MonthGrid
        slug={workspace.slug}
        month={shown}
        today={today}
        posts={posts.filter((p) => p.scheduledAt)}
        canSchedule={can({ isOwner: me.isOwner, role: workspace.role }, 'post.schedule')}
      />
    </>
  );
}
