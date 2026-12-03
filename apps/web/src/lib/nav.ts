/** The brand-scoped screens, in sidebar order. */
export const SECTIONS = [
  { segment: 'home', label: 'Home' },
  { segment: 'new', label: 'New post' },
  { segment: 'review', label: 'Review' },
  { segment: 'posts', label: 'Posts' },
  { segment: 'calendar', label: 'Calendar' },
  { segment: 'inbox', label: 'Inbox' },
  { segment: 'settings', label: 'Settings' },
] as const;

// The Inbox arrives with WhatsApp, which is on hold: its page stays, the menu leaves it out.
export const MENU = SECTIONS.filter((s) => s.segment !== 'inbox');

export function workspacePath(slug: string, segment = 'home'): string {
  return `/w/${encodeURIComponent(slug)}/${segment}`;
}

/** One post's page. */
export function postPath(slug: string, id: string): string {
  return `${workspacePath(slug, 'posts')}/${encodeURIComponent(id)}`;
}

/**
 * The same screen under another brand: /w/brand-a/calendar → /w/brand-b/calendar. Anything below
 * the section (a post id, say) belongs to the old brand, so only the section is carried over; a
 * path outside /w/<slug>/<section> lands on the new brand's Home.
 */
export function switchSlugPath(pathname: string, newSlug: string): string {
  const section = /^\/w\/[^/]+\/([^/?#]+)/.exec(pathname)?.[1];
  const known = SECTIONS.some((s) => s.segment === section);
  return workspacePath(newSlug, known && section ? section : 'home');
}

/** True when `pathname` is `href` or a page below it. */
export function isActivePath(pathname: string, href: string): boolean {
  // People sits under /owner but has its own menu entry.
  if (href === OWNER_PATH) return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** The Owner's tools, above every brand. */
export const OWNER_PATH = '/owner';
/** Who may use the product and which brands they get (Owner only). */
export const PEOPLE_PATH = '/owner/people';
