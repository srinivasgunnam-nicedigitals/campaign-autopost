import type { ReactNode } from 'react';
import { getMe } from '@/lib/server-api';

// Every signed-in page. Middleware only checks that a session cookie exists; asking the API here
// is what turns a stale cookie into a trip to /login (getMe redirects on 401). The result is
// cached for the request, so the pages below reuse it.
export default async function AppLayout({ children }: { children: ReactNode }) {
  await getMe();
  return children;
}
