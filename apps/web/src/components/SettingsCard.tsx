import { type ReactNode, useId } from 'react';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';

/**
 * A titled card from the Settings mockup. The heading names the section, so each card is a
 * landmark region a screen reader can jump to. `action` sits beside the title (Team's invite).
 */
export function SettingsCard({
  title,
  action,
  className,
  children,
}: {
  title: string;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <Card aria-labelledby={id} className={cn('gap-3 px-6 py-5', className)}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id={id} className="font-display text-lg font-semibold">
          {title}
        </h2>
        {action}
      </div>
      {children}
    </Card>
  );
}

/** A completed action, in a plain sentence, announced politely. Renders nothing when empty. */
export function StatusLine({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="text-sm text-ok-foreground empty:hidden">
      {children}
    </p>
  );
}
