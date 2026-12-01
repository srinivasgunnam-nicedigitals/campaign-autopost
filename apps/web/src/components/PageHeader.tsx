import type { ReactNode } from 'react';

/** A screen's title, with an optional muted line under it, as in the mockups' page header. */
export function PageHeader({ title, subtitle }: { title: string; subtitle?: ReactNode }) {
  return (
    <header className="flex flex-col gap-1">
      <h1 className="text-[26px] font-bold leading-tight tracking-[-0.01em]">{title}</h1>
      {subtitle ? <p className="text-sm text-muted-foreground">{subtitle}</p> : null}
    </header>
  );
}
