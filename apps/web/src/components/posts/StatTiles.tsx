import Link from 'next/link';
import { Card } from '@/components/ui/card';

export interface Stat {
  label: string;
  value: string;
  /** Where the number leads; each tile is a way into the posts it counts. */
  href?: string;
}

/** A row of numbers, each one a link to the posts behind it. */
export function StatTiles({ stats, label }: { stats: Stat[]; label: string }) {
  return (
    <ul aria-label={label} className="grid grid-cols-2 gap-3 min-[820px]:grid-cols-4">
      {stats.map((s) => {
        const body = (
          <>
            <span className="text-[13px] text-muted-foreground">{s.label}</span>
            <span className="font-display text-2xl font-semibold leading-tight">{s.value}</span>
          </>
        );
        return (
          <li key={s.label}>
            <Card className="h-full gap-0 p-0">
              {s.href ? (
                <Link
                  href={s.href}
                  className="flex min-h-[76px] flex-col gap-1 rounded-xl px-4 py-3 text-foreground no-underline hover:bg-muted"
                >
                  {body}
                </Link>
              ) : (
                <div className="flex min-h-[76px] flex-col gap-1 px-4 py-3">{body}</div>
              )}
            </Card>
          </li>
        );
      })}
    </ul>
  );
}
