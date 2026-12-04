'use client';

import { fromLocalInput, type PostSummary, toLocalInput } from '@cap/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type ReactNode, useState } from 'react';
import { FormError } from '@/components/auth/FormError';
import { PostChip } from '@/components/posts/PostChip';
import { Button } from '@/components/ui/button';
import { ApiError, api } from '@/lib/api';
import { workspacePath } from '@/lib/nav';
import { cn } from '@/lib/utils';
import { addDays, dayLabel, hourSlots, movedTo, slotOf, weekDays, weekLabel } from '@/lib/week';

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

const localOf = (p: PostSummary) => toLocalInput(p.scheduledAt as string);
const clockLabel = (hour: number) => `${hour % 12 || 12} ${hour < 12 ? 'am' : 'pm'}`;
const ARROW =
  'flex min-h-11 items-center rounded-md border border-input px-4 text-sm text-foreground no-underline hover:bg-muted hover:text-foreground';
const TAB =
  'flex min-h-11 items-center rounded-[9px] px-4 text-sm text-muted-foreground no-underline';

interface DropHandlers {
  onDragOver: (e: { preventDefault: () => void }) => void;
  onDrop: () => void;
}

export function CalendarGrid({
  slug,
  month,
  week,
  today,
  posts,
  canSchedule,
}: {
  slug: string;
  /** Set for the month view; null shows the week holding `week`. */
  month: string | null;
  week: string;
  today: string;
  posts: PostSummary[];
  canSchedule: boolean;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const base = workspacePath(slug, 'calendar');
  const sorted = [...posts].sort((a, b) => localOf(a).localeCompare(localOf(b)));
  const on = (day: string) => sorted.filter((p) => localOf(p).startsWith(day));

  // A drop moves the post to that day, and to that row's hours in the week view.
  async function move(day: string, slot?: number) {
    const post = posts.find((p) => p.id === dragging);
    setDragging(null);
    if (!post?.scheduledAt) return;
    const from = localOf(post);
    if (from.startsWith(day) && (slot === undefined || slotOf(from) === slot)) return;
    const scheduledAt = fromLocalInput(movedTo(from, day, slot));
    if (!scheduledAt) return;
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

  const drop = (day: string, slot?: number): DropHandlers => ({
    onDragOver: (e) => {
      if (dragging) e.preventDefault();
    },
    onDrop: () => void move(day, slot),
  });

  const chip = (p: PostSummary) => (
    <PostChip
      key={p.id}
      slug={slug}
      post={p}
      draggable={canSchedule && p.status === 'approved'}
      onDragStart={() => setDragging(p.id)}
    />
  );

  const days = weekDays(week);
  const weekPosts = days.flatMap(on);
  const slots = hourSlots(weekPosts.map(localOf));
  const previous = month ? `month=${otherMonth(month, -1)}` : `week=${addDays(week, -7)}`;
  const next = month ? `month=${otherMonth(month, 1)}` : `week=${addDays(week, 7)}`;
  const currentMonth = today.slice(0, 7);
  const showsToday = month ? month === currentMonth : days.includes(today);

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {error ? <FormError>{error}</FormError> : null}
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="font-display text-lg font-semibold">
          {month ? MONTH.format(utc(month)) : weekLabel(week)}
        </h2>
        {showsToday ? null : (
          <Button asChild variant="outline">
            <Link href={month ? `${base}?month=${currentMonth}` : base}>Today</Link>
          </Button>
        )}
        <Link href={`${base}?${previous}`} className={ARROW}>
          Previous
        </Link>
        <Link href={`${base}?${next}`} className={ARROW}>
          Next
        </Link>
        <nav aria-label="View" className="ml-auto flex gap-1 rounded-md bg-card p-1">
          <Link
            href={base}
            aria-current={month ? undefined : 'true'}
            className={cn(TAB, !month && 'bg-muted font-semibold text-foreground')}
          >
            Week
          </Link>
          <Link
            href={`${base}?month=${week.slice(0, 7)}`}
            aria-current={month ? 'true' : undefined}
            className={cn(TAB, month && 'bg-muted font-semibold text-foreground')}
          >
            Month
          </Link>
        </nav>
      </div>
      {canSchedule ? (
        <p className="text-sm text-muted-foreground">
          Drag a scheduled post to move it, or open it to change the time. Times are India time.
        </p>
      ) : null}

      {month ? (
        <MonthView month={month} today={today} on={on} chip={chip} drop={drop} />
      ) : (
        <>
          {/* Wide screens: days across, two-hour rows down. */}
          <div className="hidden overflow-hidden rounded-xl border border-border bg-field min-[1100px]:block">
            <div className="grid grid-cols-[64px_repeat(7,minmax(0,1fr))] border-b border-border">
              <span />
              {days.map((d) => (
                <time
                  key={d}
                  dateTime={d}
                  className={cn(
                    'px-2 py-3 text-[13px] text-muted-foreground',
                    d === today && 'font-bold text-link shadow-[inset_0_-2px_0_var(--primary)]',
                  )}
                >
                  {d === today ? `Today · ${dayLabel(d)}` : dayLabel(d)}
                </time>
              ))}
            </div>
            {slots.map((slot) => (
              <div
                key={slot}
                className="grid min-h-20 grid-cols-[64px_repeat(7,minmax(0,1fr))] border-b border-border last:border-b-0"
              >
                <span className="p-2 text-xs text-muted-foreground">{clockLabel(slot)}</span>
                {days.map((d) => (
                  <section
                    key={d}
                    aria-label={`${dayLabel(d)}, ${clockLabel(slot)}`}
                    {...drop(d, slot)}
                    className={cn(
                      'flex min-w-0 flex-col gap-1.5 border-l border-border p-1.5',
                      d === today && 'bg-card',
                    )}
                  >
                    {on(d)
                      .filter((p) => slotOf(localOf(p)) === slot)
                      .map(chip)}
                  </section>
                ))}
              </div>
            ))}
          </div>
          {/* Narrow screens: the week as a list of the days that have something. */}
          <ul className="flex flex-col gap-2 min-[1100px]:hidden">
            {days
              .filter((d) => on(d).length > 0)
              .map((d) => (
                <li key={d} className="flex flex-col gap-2 rounded-xl bg-card p-3">
                  <span className="text-sm text-muted-foreground">{dayLabel(d)}</span>
                  {on(d).map(chip)}
                </li>
              ))}
          </ul>
          {weekPosts.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing scheduled this week.</p>
          ) : null}
        </>
      )}
    </div>
  );
}

function MonthView({
  month,
  today,
  on,
  chip,
  drop,
}: {
  month: string;
  today: string;
  on: (day: string) => PostSummary[];
  chip: (p: PostSummary) => ReactNode;
  drop: (day: string) => DropHandlers;
}) {
  const first = utc(month);
  const lead = (first.getUTCDay() + 6) % 7;
  const length = utc(otherMonth(month, 1), 0).getUTCDate();
  const days = Array.from({ length }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
  return (
    <div className="grid grid-cols-1 gap-1 min-[1100px]:grid-cols-7">
      {WEEKDAYS.map((d) => (
        <p
          key={d}
          className="hidden px-1 text-xs font-semibold text-muted-foreground min-[1100px]:block"
        >
          {d}
        </p>
      ))}
      {Array.from({ length: lead }, (_, i) => (
        <div key={`blank-${WEEKDAYS[i]}`} className="hidden min-[1100px]:block" />
      ))}
      {days.map((day) => (
        <section
          key={day}
          aria-label={day}
          {...drop(day)}
          className={cn(
            'flex min-h-24 min-w-0 flex-col gap-1 rounded-[10px] border border-border bg-field p-1.5',
            day === today && 'border-primary',
            // On a phone the grid is a list, so empty days only add scrolling.
            on(day).length === 0 && 'hidden min-[1100px]:flex',
          )}
        >
          <p className="text-xs text-muted-foreground">{Number(day.slice(8))}</p>
          {on(day).map(chip)}
        </section>
      ))}
    </div>
  );
}
