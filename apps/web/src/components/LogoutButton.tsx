'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { FormError } from '@/components/auth/FormError';
import { Button } from '@/components/ui/button';
import { ApiError, api } from '@/lib/api';
import { cn } from '@/lib/utils';

export function LogoutButton({ className }: { className?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A click before hydration would do nothing at all: keep the button off until React is ready.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);

  async function logOut() {
    setBusy(true);
    setError(null);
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
    <div className={cn('flex flex-col gap-2', className)}>
      {error ? <FormError>{error}</FormError> : null}
      <Button variant="outline" onClick={logOut} disabled={busy || !ready}>
        {busy ? 'Logging out…' : 'Log out'}
      </Button>
    </div>
  );
}
