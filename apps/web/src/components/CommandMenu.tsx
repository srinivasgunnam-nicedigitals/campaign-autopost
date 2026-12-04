'use client';

import type { WorkspaceSummary } from '@cap/shared';
import { useRouter } from 'next/navigation';
import { type FormEvent, useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { MENU, OWNER_PATH, PEOPLE_PATH, workspacePath } from '@/lib/nav';
import { useHydrated } from '@/lib/use-hydrated';
import { cn } from '@/lib/utils';

type Brand = Pick<WorkspaceSummary, 'name' | 'slug'>;

/** "Search or jump to": any screen, brand or post, from the keyboard (Ctrl or ⌘ with K). */
export function CommandMenu({
  current,
  brands,
  isOwner,
  variant = 'full',
}: {
  current: Brand | null;
  brands: Brand[];
  isOwner: boolean;
  variant?: 'full' | 'icon';
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (variant !== 'full') return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [variant]);

  const places = [
    ...(current
      ? MENU.map((s) => ({ label: s.label, href: workspacePath(current.slug, s.segment) }))
      : []),
    ...(isOwner
      ? [
          { label: 'People', href: PEOPLE_PATH },
          { label: 'Owner tools', href: OWNER_PATH },
        ]
      : []),
    ...brands
      .filter((b) => b.slug !== current?.slug)
      .map((b) => ({ label: `Go to ${b.name}`, href: workspacePath(b.slug) })),
  ];
  const text = query.trim();
  const found = places.filter((p) => p.label.toLowerCase().includes(text.toLowerCase()));
  const options =
    text && current
      ? [
          ...found,
          {
            label: `Search posts for “${text}”`,
            href: `${workspacePath(current.slug, 'posts')}?${new URLSearchParams({ q: text })}`,
          },
        ]
      : found;

  function go(href: string) {
    setOpen(false);
    setQuery('');
    router.push(href);
  }

  // Enter in the box takes the first match.
  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (options[0]) go(options[0].href);
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        disabled={!hydrated}
        aria-label="Search or jump to"
        className={cn(
          'flex size-11 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-md border border-border text-left text-sm text-muted-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring',
          variant === 'full' &&
            'min-[820px]:h-auto min-[820px]:min-h-11 min-[820px]:w-full min-[820px]:justify-start min-[820px]:px-3',
        )}
      >
        <svg
          aria-hidden="true"
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        >
          <circle cx="11" cy="11" r="7" />
          <path d="M20 20l-3.5-3.5" />
        </svg>
        {variant === 'full' ? (
          <>
            <span className="hidden flex-1 min-[820px]:inline">Search or jump to…</span>
            <kbd className="hidden rounded-md border border-border px-1.5 py-0.5 font-sans text-[11px] min-[820px]:inline">
              Ctrl K
            </kbd>
          </>
        ) : null}
      </DialogTrigger>
      <DialogContent
        aria-describedby={undefined}
        className="top-[15vh] max-h-[calc(85dvh-1rem)] max-w-lg translate-y-0 gap-3"
      >
        <DialogTitle>Search or jump to</DialogTitle>
        <form onSubmit={onSubmit}>
          <Input
            aria-label="Type a screen, a brand or words from a post"
            placeholder="Type a screen, a brand or words from a post"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </form>
        <ul className="flex max-h-80 flex-col gap-0.5 overflow-y-auto">
          {options.map((o) => (
            <li key={o.href}>
              <button
                type="button"
                onClick={() => go(o.href)}
                className="flex min-h-11 w-full cursor-pointer items-center rounded-md px-3 text-left text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
              >
                {o.label}
              </button>
            </li>
          ))}
        </ul>
        {options.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing matches.</p>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
