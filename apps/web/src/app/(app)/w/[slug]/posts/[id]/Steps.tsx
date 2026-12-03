import type { PostStatus } from '@cap/shared';
import { cn } from '@/lib/utils';

const STEPS: { status: PostStatus; label: string }[] = [
  { status: 'draft', label: 'Draft' },
  { status: 'in_review', label: 'In approval' },
  { status: 'approved', label: 'On the schedule' },
  { status: 'published', label: 'Out' },
];

/** Where the post is on its way out. A failed post stopped at the schedule. */
export function Steps({ status }: { status: PostStatus }) {
  const failed = status === 'failed';
  const current = failed ? 'approved' : status;
  return (
    <ol
      aria-label="Where this post is"
      className="grid grid-cols-2 gap-1.5 text-[13px] min-[640px]:grid-cols-4"
    >
      {STEPS.map((s) => {
        const here = s.status === current;
        return (
          <li
            key={s.status}
            aria-current={here ? 'step' : undefined}
            className={cn(
              'rounded-[10px] bg-card px-3 py-2.5 text-muted-foreground',
              here &&
                'bg-info font-semibold text-info-foreground shadow-[inset_0_3px_0_var(--primary)]',
              here && failed && 'bg-destructive-soft text-destructive shadow-none',
            )}
          >
            {here && failed ? "Didn't go out" : s.label}
          </li>
        );
      })}
    </ol>
  );
}
