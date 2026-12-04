'use client';

import type { WorkspaceSummary } from '@cap/shared';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { type KeyboardEvent, useId, useRef, useState } from 'react';
import { BrandSwitcher } from '@/components/BrandSwitcher';
import { CommandMenu } from '@/components/CommandMenu';
import { LogoutButton } from '@/components/LogoutButton';
import { Button } from '@/components/ui/button';
import { isActivePath, MENU, OWNER_PATH, PEOPLE_PATH, workspacePath } from '@/lib/nav';
import { useHydrated } from '@/lib/use-hydrated';
import { cn } from '@/lib/utils';

type Brand = Pick<WorkspaceSummary, 'name' | 'slug'>;

const LINK =
  'flex min-h-11 items-center justify-between gap-2 rounded-md px-3 text-[15px] no-underline outline-none focus-visible:ring-2 focus-visible:ring-ring';
const ACTIVE = 'bg-info font-semibold text-info-foreground hover:text-info-foreground';
const IDLE = 'text-[#c4c4cc] hover:bg-muted hover:text-foreground';
// Two across on a phone, so the menu does not push the page far down; one column beside it.
const GROUP = 'grid grid-cols-2 gap-0.5 min-[820px]:grid-cols-1';

function NavLink({
  href,
  label,
  pathname,
  count,
  onClick,
}: {
  href: string;
  label: string;
  pathname: string;
  count?: number;
  onClick: () => void;
}) {
  const active = isActivePath(pathname, href);
  return (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      onClick={onClick}
      className={cn(LINK, active ? ACTIVE : IDLE)}
    >
      {label}
      {count ? (
        <span className="rounded-full bg-warn px-2 py-0.5 text-xs font-semibold text-warn-foreground">
          {count}
          <span className="sr-only"> waiting</span>
        </span>
      ) : null}
    </Link>
  );
}

/** Brand navigation folds into a disclosure panel below 820px. */
export function Sidebar({
  current,
  brands,
  email,
  isOwner,
  waiting,
}: {
  current: Brand | null;
  brands: Brand[];
  email: string;
  isOwner: boolean;
  waiting: number;
}) {
  const pathname = usePathname();
  const hydrated = useHydrated();
  const panelId = useId();
  const toggle = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);

  function close() {
    setOpen(false);
  }

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    // The search dialog is portalled and handles Escape separately.
    if (
      event.key === 'Escape' &&
      open &&
      toggle.current?.getClientRects().length &&
      event.currentTarget.contains(event.target as Node)
    ) {
      close();
      toggle.current.focus();
    }
  }

  return (
    <nav
      aria-label="Main"
      onKeyDown={onKeyDown}
      className="flex w-full flex-col gap-3 border-b border-border px-3.5 py-3 min-[820px]:sticky min-[820px]:top-0 min-[820px]:h-dvh min-[820px]:w-[264px] min-[820px]:shrink-0 min-[820px]:gap-4 min-[820px]:overflow-y-auto min-[820px]:border-r min-[820px]:border-b-0 min-[820px]:py-5"
    >
      <div className="flex min-w-0 items-center gap-2 min-[820px]:flex-col min-[820px]:items-stretch min-[820px]:gap-4">
        <div className="min-w-0 flex-1">
          <BrandSwitcher current={current} brands={brands} />
        </div>
        <CommandMenu current={current} brands={brands} isOwner={isOwner} />
        <Button
          ref={toggle}
          variant="outline"
          disabled={!hydrated}
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((expanded) => !expanded)}
          className="shrink-0 min-[820px]:hidden"
        >
          Menu
        </Button>
      </div>
      <div
        id={panelId}
        className={cn(open ? 'flex' : 'hidden', 'flex-1 flex-col gap-4 min-[820px]:flex')}
      >
        {current ? (
          <div className={GROUP}>
            {MENU.map(({ segment, label }) => (
              <NavLink
                key={segment}
                href={workspacePath(current.slug, segment)}
                label={label}
                pathname={pathname}
                count={segment === 'review' ? waiting : undefined}
                onClick={close}
              />
            ))}
          </div>
        ) : null}
        {/* Shown to Owners only; the pages themselves 404 for anyone else. */}
        {isOwner ? (
          <div className="flex flex-col gap-1 border-t border-border pt-3">
            <p className="px-3 text-xs text-muted-foreground">Owner</p>
            <div className={GROUP}>
              <NavLink href={PEOPLE_PATH} label="People" pathname={pathname} onClick={close} />
              <NavLink href={OWNER_PATH} label="Owner tools" pathname={pathname} onClick={close} />
            </div>
          </div>
        ) : null}
        <div className="flex flex-col gap-2 border-t border-border pt-4 min-[820px]:mt-auto">
          <p className="truncate px-1 text-[13px] text-muted-foreground" title={email}>
            Signed in as {email}
          </p>
          <LogoutButton />
        </div>
      </div>
    </nav>
  );
}
