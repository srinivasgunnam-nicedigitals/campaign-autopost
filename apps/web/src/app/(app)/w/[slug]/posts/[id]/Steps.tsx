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
      className="flex items-stretch gap-1.5 text-[13px] min-[640px]:gap-3"
    >
      {STEPS.map((s, i) => {
        const here = s.status === current;
        return (
          <li
            key={s.status}
            aria-current={here ? 'step' : undefined}
            className="flex items-stretch gap-1.5 min-[640px]:gap-3"
          >
            {i > 0 ? (
              <span aria-hidden="true" className="py-2 text-muted-foreground">
                →
              </span>
            ) : null}
            <span
              className={cn(
                'whitespace-nowrap py-2 text-muted-foreground',
                here && 'font-bold text-foreground shadow-[inset_0_3px_0_var(--primary)]',
                here && failed && 'text-destructive',
              )}
            >
              {here && failed ? "Didn't go out" : s.label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
