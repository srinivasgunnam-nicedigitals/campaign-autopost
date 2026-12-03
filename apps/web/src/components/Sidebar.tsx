'use client';

import type { WorkspaceSummary } from '@cap/shared';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { BrandSwitcher } from '@/components/BrandSwitcher';
import { LogoutButton } from '@/components/LogoutButton';
import { isActivePath, OWNER_PATH, PEOPLE_PATH, SECTIONS, workspacePath } from '@/lib/nav';
import { cn } from '@/lib/utils';

type Brand = Pick<WorkspaceSummary, 'name' | 'slug'>;

const LINK =
  'flex min-h-11 items-center rounded-[8px] px-3 text-sm no-underline outline-none focus-visible:ring-2 focus-visible:ring-ring';
const ACTIVE = 'bg-[#EFF6FF] font-semibold text-[#1D4ED8] hover:text-[#1D4ED8]';
const IDLE = 'text-[#3F3F46] hover:bg-muted hover:text-foreground';

function NavLink({ href, label, pathname }: { href: string; label: string; pathname: string }) {
  const active = isActivePath(pathname, href);
  return (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      className={cn(LINK, active ? ACTIVE : IDLE)}
    >
      {label}
    </Link>
  );
}

/**
 * The menu from docs/mockups/Main.dc.html: brand switcher, the brand's screens, and Log out at
 * the bottom. From 820px it is a 240px column beside the content; below that it stacks above it.
 * Count badges arrive with the data they count. Outside a brand (the Owner tools page) `current`
 * is null: the switcher picks a brand and there are no brand screens to list.
 */
export function Sidebar({
  current,
  brands,
  email,
  isOwner,
}: {
  current: Brand | null;
  brands: Brand[];
  email: string;
  isOwner: boolean;
}) {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Main"
      className="flex w-full flex-col gap-1 border-b border-border bg-card px-4 py-5 min-[820px]:sticky min-[820px]:top-0 min-[820px]:h-dvh min-[820px]:w-60 min-[820px]:shrink-0 min-[820px]:overflow-y-auto min-[820px]:border-r min-[820px]:border-b-0"
    >
      <BrandSwitcher current={current} brands={brands} />
      {current
        ? SECTIONS.map(({ segment, label }) => (
            <NavLink
              key={segment}
              href={workspacePath(current.slug, segment)}
              label={label}
              pathname={pathname}
            />
          ))
        : null}
      {/* Shown to Owners only; the pages themselves 404 for anyone else. */}
      {isOwner ? (
        <>
          <NavLink href={PEOPLE_PATH} label="People" pathname={pathname} />
          <NavLink href={OWNER_PATH} label="Owner tools" pathname={pathname} />
        </>
      ) : null}
      <div className="mt-4 flex flex-col gap-2 border-t border-border pt-4 min-[820px]:mt-auto">
        <p className="truncate px-1 text-xs text-muted-foreground" title={email}>
          Signed in as {email}
        </p>
        <LogoutButton />
      </div>
    </nav>
  );
}
