import { type NextRequest, NextResponse } from 'next/server';

// Mirrors the API's cookie name. Only its presence is checked here: the API decides whether the
// session is real, and a page that gets a 401 from it sends the person to /login.
const SESSION_COOKIE = 'sid';

/** Pages anyone may open without a session. */
export function isPublicPath(pathname: string): boolean {
  return pathname === '/login' || pathname.startsWith('/invite/');
}

export function middleware(req: NextRequest): NextResponse {
  const { pathname, search } = req.nextUrl;
  if (isPublicPath(pathname) || req.cookies.has(SESSION_COOKIE)) return NextResponse.next();
  const login = req.nextUrl.clone();
  login.pathname = '/login';
  login.search = '';
  if (pathname !== '/') login.searchParams.set('next', `${pathname}${search}`);
  return NextResponse.redirect(login);
}

export const config = {
  // Skip the /api rewrite, Next's own assets, real static files (by extension only, so a page
  // like /w/acme.co is still guarded) and the public pages (also checked above, in case the
  // pattern is ever loosened). `login$` is anchored so /login-anything is not skipped.
  matcher: [
    '/((?!api/|_next/|login$|invite/|.*\\.(?:ico|png|jpe?g|gif|svg|webp|avif|txt|xml|webmanifest|woff2?)$).*)',
  ],
};
