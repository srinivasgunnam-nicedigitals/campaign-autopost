'use client';

import type { WorkspaceSummary } from '@cap/shared';
import { usePathname, useRouter } from 'next/navigation';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { switchSlugPath } from '@/lib/nav';
import { useHydrated } from '@/lib/use-hydrated';

type Brand = Pick<WorkspaceSummary, 'name' | 'slug'>;

function BrandMark({ name }: { name: string }) {
  return (
    <span
      aria-hidden="true"
      className="flex size-7 shrink-0 items-center justify-center rounded-[8px] bg-primary text-[13px] font-semibold text-primary-foreground"
    >
      {name.trim().charAt(0).toUpperCase() || '?'}
    </span>
  );
}

const BOX =
  'flex min-h-12 w-full items-center justify-between gap-2 rounded-md border border-border bg-card px-3 py-2 text-left text-sm font-semibold text-foreground';

/**
 * Switch to the same screen in another brand. On an Owner page, changing brand opens Home
 * because the current page does not belong to a brand.
 */
export function BrandSwitcher({ current, brands }: { current: Brand | null; brands: Brand[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const hydrated = useHydrated();

  const label = current ? (
    <span className="flex min-w-0 items-center gap-2.5">
      <BrandMark name={current.name} />
      <span className="truncate">{current.name}</span>
    </span>
  ) : (
    <span className="truncate text-muted-foreground">
      {brands.length > 0 ? 'Choose a brand' : 'No brands yet'}
    </span>
  );

  // Nothing to switch to: a plain label, not a button that opens a one-item menu.
  if (current ? brands.length < 2 : brands.length === 0) {
    return <div className={BOX}>{label}</div>;
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={!hydrated}
        aria-label={current ? `Switch brand. Current brand: ${current.name}` : 'Choose a brand'}
        className={`${BOX} cursor-pointer outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2`}
      >
        {label}
        <svg
          aria-hidden="true"
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="var(--muted-foreground)"
          strokeWidth="2"
          className="shrink-0"
        >
          <path d="M6 9l6 6 6-6" />
        </svg>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuLabel>Your brands</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={current?.slug ?? ''}
          onValueChange={(slug) => {
            if (slug !== current?.slug) router.push(switchSlugPath(pathname, slug));
          }}
        >
          {brands.map((b) => (
            <DropdownMenuRadioItem key={b.slug} value={b.slug}>
              <BrandMark name={b.name} />
              <span className="truncate">{b.name}</span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
