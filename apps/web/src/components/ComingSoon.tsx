import type { ReactNode } from 'react';

/** Stands in for a screen that a later phase builds. */
export function ComingSoon({ children }: { children: ReactNode }) {
  return (
    <section className="rounded-xl border border-border bg-card px-6 py-5 text-sm text-muted-foreground">
      <p>{children}</p>
    </section>
  );
}
