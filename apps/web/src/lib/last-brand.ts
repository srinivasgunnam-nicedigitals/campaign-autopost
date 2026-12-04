import type { WorkspaceSummary } from '@cap/shared';

type Brand = Pick<WorkspaceSummary, 'name' | 'slug'>;

export const LAST_BRAND_COOKIE = 'last_brand';

export function pickLastBrand(brands: Brand[], cookie: string | undefined): Brand | null {
  return brands.find(({ slug }) => slug === cookie) ?? brands[0] ?? null;
}
