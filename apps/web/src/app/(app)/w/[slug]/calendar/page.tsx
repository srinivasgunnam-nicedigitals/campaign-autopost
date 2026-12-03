import { can, toLocalInput } from '@cap/shared';
import type { Metadata } from 'next';
import { NewPostButton } from '@/components/NewPostButton';
import { PageHeader } from '@/components/PageHeader';
import { getMe, getPosts, getWorkspace } from '@/lib/server-api';
import { CalendarGrid } from './CalendarGrid';

export const metadata: Metadata = { title: 'Calendar · Campaign Autopost' };

const isDay = (value: string) =>
  /^\d{4}-\d\d-\d\d$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));

/** A week by default; `?month=yyyy-mm` shows that month, `?week=yyyy-mm-dd` that week. */
export default async function CalendarPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ month?: string; week?: string }>;
}) {
  const [{ slug }, { month, week }] = await Promise.all([params, searchParams]);
  const [me, workspace] = await Promise.all([getMe(), getWorkspace(slug)]);
  const posts = await getPosts(workspace.slug);
  const today = toLocalInput(new Date()).slice(0, 10);
  const shownMonth = /^\d{4}-(0[1-9]|1[0-2])$/.test(month ?? '') ? (month as string) : null;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageHeader title="Calendar" subtitle={workspace.name} />
        <NewPostButton slug={workspace.slug} />
      </div>
      <CalendarGrid
        slug={workspace.slug}
        month={shownMonth}
        week={isDay(week ?? '') ? (week as string) : today}
        today={today}
        posts={posts.filter((p) => p.scheduledAt)}
        canSchedule={can({ isOwner: me.isOwner, role: workspace.role }, 'post.schedule')}
      />
    </>
  );
}
