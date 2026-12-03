'use client';

import type { WorkspaceSummary } from '@cap/shared';
import { useRouter } from 'next/navigation';
import { type FormEvent, useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { MENU, OWNER_PATH, PEOPLE_PATH, workspacePath } from '@/lib/nav';
import { useHydrated } from '@/lib/use-hydrated';

type Brand = Pick<WorkspaceSummary, 'name' | 'slug'>;

/** "Search or jump to": any screen, brand or post, from the keyboard (Ctrl or ⌘ with K). */
export function CommandMenu({
  current,
  brands,
  isOwner,
}: {
  current: Brand | null;
  brands: Brand[];
  isOwner: boolean;
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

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
        className="flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-md border border-border px-3 text-left text-sm text-muted-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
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
        <span className="flex-1">Search or jump to…</span>
        <kbd className="hidden rounded-md border border-border px-1.5 py-0.5 font-sans text-[11px] min-[820px]:inline">
          Ctrl K
        </kbd>
      </DialogTrigger>
      <DialogContent aria-describedby={undefined} className="max-w-lg gap-3">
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
