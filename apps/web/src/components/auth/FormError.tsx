import type { ReactNode } from 'react';

/** A failed action, in a plain sentence, announced to screen readers as it appears. */
export function FormError({ children }: { children: ReactNode }) {
  return (
    <div
      role="alert"
      className="rounded-md border border-destructive/30 bg-destructive-soft px-3.5 py-3 text-sm text-destructive"
    >
      {children}
    </div>
  );
}
