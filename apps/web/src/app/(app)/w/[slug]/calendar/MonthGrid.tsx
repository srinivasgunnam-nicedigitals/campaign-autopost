'use client';

import { fromLocalInput, type PostSummary, toLocalInput } from '@cap/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { FormError } from '@/components/auth/FormError';
import { Card } from '@/components/ui/card';
import { ApiError, api } from '@/lib/api';
import { workspacePath } from '@/lib/nav';
import { postTitle, STATUS_CLASS, STATUS_LABEL } from '@/lib/posts';
import { cn } from '@/lib/utils';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONTH = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });

// Calendar days are plain dates, so UTC arithmetic keeps them from shifting.
const utc = (month: string, day = 1) => {
  const [y = 0, m = 1] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, day));
};
const otherMonth = (month: string, by: number) => {
  const d = utc(month);
  d.setUTCMonth(d.getUTCMonth() + by);
  return d.toISOString().slice(0, 7);
};

export function MonthGrid({
  slug,
  month,
  today,
  posts,
  canSchedule,
}: {
  slug: string;
  month: string;
  today: string;
  posts: PostSummary[];
  canSchedule: boolean;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);

  const first = utc(month);
  const lead = (first.getUTCDay() + 6) % 7;
  const length = utc(otherMonth(month, 1), 0).getUTCDate();
  const days = Array.from({ length }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
  const on = (day: string) =>
    posts
      .filter((p) => toLocalInput(p.scheduledAt as string).startsWith(day))
      .sort((a, b) => (a.scheduledAt as string).localeCompare(b.scheduledAt as string));

  // A drop moves the post to that day and keeps its time of day.
  async function move(day: string) {
    const post = posts.find((p) => p.id === dragging);
    setDragging(null);
    if (!post?.scheduledAt) return;
    const clock = toLocalInput(post.scheduledAt).slice(11);
    const scheduledAt = fromLocalInput(`${day}T${clock}`);
    if (!scheduledAt || toLocalInput(post.scheduledAt).startsWith(day)) return;
    setError(null);
    try {
      await api(`/api/workspaces/${encodeURIComponent(slug)}/posts/${post.id}/schedule`, {
        method: 'PUT',
        body: JSON.stringify({ scheduledAt }),
      });
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    }
  }

  const arrow = (by: number, label: string) => (
    <Link
      href={`${workspacePath(slug, 'calendar')}?month=${otherMonth(month, by)}`}
      className="flex min-h-11 items-center rounded-md border border-border px-4 text-sm no-underline hover:bg-muted"
    >
      {label}
    </Link>
  );

  return (
    <Card className="gap-4">
      {error ? <FormError>{error}</FormError> : null}
      <div className="flex flex-wrap items-center justify-between gap-3">
        {arrow(-1, 'Previous')}
        <h2 className="text-base font-semibold">{MONTH.format(first)}</h2>
        {arrow(1, 'Next')}
      </div>
      <div className="grid grid-cols-1 gap-1 min-[820px]:grid-cols-7">
        {WEEKDAYS.map((d) => (
          <p
            key={d}
            className="hidden px-1 text-xs font-semibold text-muted-foreground min-[820px]:block"
          >
            {d}
          </p>
        ))}
        {Array.from({ length: lead }, (_, i) => (
          <div key={`blank-${WEEKDAYS[i]}`} className="hidden min-[820px]:block" />
        ))}
        {days.map((day) => {
          const items = on(day);
          return (
            <section
              key={day}
              aria-label={day}
              onDragOver={(e) => {
                if (dragging) e.preventDefault();
              }}
              onDrop={() => void move(day)}
              className={cn(
                'flex min-h-24 flex-col gap-1 rounded-[8px] border border-border p-1.5',
                day === today && 'border-primary',
                // On a phone the grid is a list, so empty days only add scrolling.
                items.length === 0 && 'hidden min-[820px]:flex',
              )}
            >
              <p className="text-xs text-muted-foreground">{Number(day.slice(8))}</p>
              {items.map((p) => (
                <Link
                  key={p.id}
                  href={`${workspacePath(slug, 'review')}/${p.id}`}
                  draggable={canSchedule && p.status === 'approved'}
                  onDragStart={() => setDragging(p.id)}
                  title={STATUS_LABEL[p.status]}
                  className={cn(
                    'flex min-h-11 flex-col justify-center rounded-[6px] px-2 py-1 text-xs no-underline',
                    STATUS_CLASS[p.status],
                  )}
                >
                  <span className="font-semibold">
                    {toLocalInput(p.scheduledAt as string).slice(11)}
                  </span>
                  <span className="truncate">{postTitle(p)}</span>
                </Link>
              ))}
            </section>
          );
        })}
      </div>
      {posts.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing scheduled yet.</p>
      ) : null}
      {canSchedule ? (
        <p className="text-[13px] text-muted-foreground">
          Drag a scheduled post to another day to move it, or open it to change the time.
        </p>
      ) : null}
    </Card>
  );
}
