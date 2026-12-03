import type { ReactNode } from 'react';

/** A screen's title, with an optional muted line under it, as in the mockups' page header. */
export function PageHeader({
  title,
  subtitle,
  as: Heading = 'h1',
}: {
  title: string;
  subtitle?: ReactNode;
  /** h2 where the screen already has its own h1 (the post being reviewed). */
  as?: 'h1' | 'h2';
}) {
  return (
    <header className="flex min-w-0 flex-col gap-1">
      <Heading className="break-words font-display text-[30px] font-semibold leading-tight tracking-[-0.02em]">
        {title}
      </Heading>
      {subtitle ? <p className="text-sm text-muted-foreground">{subtitle}</p> : null}
    </header>
  );
}
