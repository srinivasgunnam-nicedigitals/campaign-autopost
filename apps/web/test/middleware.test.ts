import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import { middleware } from '../src/middleware';

const run = (path: string, cookie?: string) =>
  middleware(
    new NextRequest(`http://localhost:3000${path}`, {
      headers: cookie ? { cookie } : {},
    }),
  );

describe('middleware', () => {
  it('sends a visitor without a session to /login, remembering where they were going', () => {
    const res = run('/w/brand-a/home?tab=1');
    expect(res.status).toBe(307);
    const to = new URL(res.headers.get('location') ?? '');
    expect(to.pathname).toBe('/login');
    expect(to.searchParams.get('next')).toBe('/w/brand-a/home?tab=1');
  });

  it('sends / to plain /login', () => {
    const to = new URL(run('/').headers.get('location') ?? '');
    expect(to.pathname).toBe('/login');
    expect(to.search).toBe('');
  });

  it('lets a request with a session cookie through', () => {
    expect(run('/w/brand-a/home', 'sid=abc').headers.get('location')).toBeNull();
  });

  it.each(['/login', '/invite/some-token'])('leaves %s open to anyone', (path) => {
    expect(run(path).headers.get('location')).toBeNull();
  });
});
