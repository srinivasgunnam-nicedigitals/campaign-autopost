import 'server-only';
import type { Me, PostSummary, WorkspaceSummary } from '@cap/shared';
import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { cache } from 'react';
import { ApiError, readError } from './api';

// Server components only (next/headers throws anywhere else). They call the API directly on its
// internal address, so they cannot lean on the browser sending the cookie: the session is
// forwarded by hand, and nothing else from the incoming request is.
const SESSION_COOKIE = 'sid';
const apiUrl = (process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:4400').replace(/\/+$/, '');

export const SERVER_FALLBACK = 'Something went wrong on our side. Please try again.';

export async function serverApi<T>(path: `/api/${string}`): Promise<T> {
  const sid = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!sid) redirect('/login');
  let res: Response;
  try {
    res = await fetch(`${apiUrl}${path}`, {
      headers: { cookie: `${SESSION_COOKIE}=${encodeURIComponent(sid)}` },
      cache: 'no-store',
    });
  } catch {
    // API down or unreachable. Never let the raw fetch error (with the internal address) out:
    // the (app) error boundary shows plain English instead.
    throw new ApiError(0, 'network_error', SERVER_FALLBACK);
  }
  // The cookie was there (middleware let us in) but the API no longer accepts it.
  if (res.status === 401) redirect('/login');
  const text = await res.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  if (!res.ok) throw readError(res.status, body);
  return body as T;
}

/** The signed-in person, fetched once per request however many components ask. */
export const getMe = cache(() => serverApi<Me>('/api/me'));

/**
 * The brand at `slug`, from the brands /api/me says this person can see. A brand they are not in
 * and one that does not exist look the same: the 404 page, so a slug never confirms a brand.
 */
export async function getWorkspace(slug: string): Promise<WorkspaceSummary> {
  const me = await getMe();
  const workspace = me.workspaces.find((w) => w.slug === slug);
  if (!workspace) notFound();
  return workspace;
}

/** The brand's posts, newest change first, fetched once per request. */
export const getPosts = cache((slug: string) =>
  serverApi<PostSummary[]>(`/api/workspaces/${encodeURIComponent(slug)}/posts`),
);
