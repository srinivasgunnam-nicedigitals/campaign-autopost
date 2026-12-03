import { describe, expect, it } from 'vitest';
import {
  isActivePath,
  OWNER_PATH,
  PEOPLE_PATH,
  switchSlugPath,
  workspacePath,
} from '../src/lib/nav';

describe('switchSlugPath', () => {
  it.each([
    ['/w/brand-a/calendar', '/w/brand-b/calendar'],
    ['/w/brand-a/home', '/w/brand-b/home'],
    ['/w/brand-a/settings', '/w/brand-b/settings'],
    // Below a section is the old brand's record: keep the section only.
    ['/w/brand-a/review/123', '/w/brand-b/review'],
    ['/w/brand-a/posts/123', '/w/brand-b/posts'],
    ['/w/brand-a', '/w/brand-b/home'],
    ['/w/brand-a/', '/w/brand-b/home'],
    ['/w/brand-a/unknown', '/w/brand-b/home'],
    ['/', '/w/brand-b/home'],
    ['/something/else', '/w/brand-b/home'],
  ])('%s → %s', (from, to) => {
    expect(switchSlugPath(from, 'brand-b')).toBe(to);
  });

  it('does not let the new slug change the path shape', () => {
    expect(switchSlugPath('/w/a/home', 'x/../y')).toBe('/w/x%2F..%2Fy/home');
  });
});

describe('workspacePath', () => {
  it('defaults to Home', () => {
    expect(workspacePath('acme')).toBe('/w/acme/home');
    expect(workspacePath('acme', 'inbox')).toBe('/w/acme/inbox');
  });
});

describe('isActivePath', () => {
  it('matches the page itself and pages below it, not a sibling with the same prefix', () => {
    expect(isActivePath('/w/a/review', '/w/a/review')).toBe(true);
    expect(isActivePath('/w/a/review/12', '/w/a/review')).toBe(true);
    expect(isActivePath('/w/a/reviews', '/w/a/review')).toBe(false);
    expect(isActivePath('/w/a/home', '/w/a/review')).toBe(false);
  });

  it('marks only People, not Owner tools, on the People page', () => {
    expect(isActivePath(PEOPLE_PATH, PEOPLE_PATH)).toBe(true);
    expect(isActivePath(PEOPLE_PATH, OWNER_PATH)).toBe(false);
    expect(isActivePath(OWNER_PATH, OWNER_PATH)).toBe(true);
  });
});
