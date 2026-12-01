'use client';

import type { Me } from '@cap/shared';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ApiError, api } from '@/lib/api';
import { FormError } from './FormError';

/** Placeholder home content until the dashboard shell (Task 12) replaces it. */
export function SignedIn() {
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    api<Me>('/api/me')
      .then((m) => {
        if (live) setMe(m);
      })
      .catch((err: unknown) => {
        if (!live) return;
        // The cookie was there (middleware let us in) but the API no longer accepts it.
        if (err instanceof ApiError && err.status === 401) router.replace('/login');
        else setError(err instanceof ApiError ? err.message : 'Something went wrong.');
      });
    return () => {
      live = false;
    };
  }, [router]);

  async function logOut() {
    setBusy(true);
    try {
      await api('/api/auth/logout', { method: 'POST' });
      router.replace('/login');
      router.refresh();
    } catch (err) {
      setBusy(false);
      setError(err instanceof ApiError ? err.message : 'Could not log out. Please try again.');
    }
  }

  return (
    <Card aria-busy={!me && !error}>
      <CardHeader>
        <CardTitle>Campaign Autopost</CardTitle>
        <CardDescription>{me ? `Signed in as ${me.email}` : 'Loading…'}</CardDescription>
      </CardHeader>
      {error ? <FormError>{error}</FormError> : null}
      <Button variant="outline" onClick={logOut} disabled={busy || (!me && !error)}>
        Log out
      </Button>
    </Card>
  );
}
