'use client';

import { CreateWorkspaceBody } from '@cap/shared';
import { useRouter } from 'next/navigation';
import { type FormEvent, useEffect, useState } from 'react';
import { FormError } from '@/components/auth/FormError';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ApiError, api } from '@/lib/api';
import { workspacePath } from '@/lib/nav';

/**
 * A new brand: one name, one button, then straight into that brand. The first-brand screen lands
 * on Home; Owner tools lands on the new brand's Settings, where its team is set up next.
 */
export function CreateBrandForm({ landOn = 'home' }: { landOn?: 'home' | 'settings' }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Until React has hydrated, a submit would be a native form post: keep the button off till then.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = CreateWorkspaceBody.safeParse({
      name: new FormData(event.currentTarget).get('name'),
    });
    if (!parsed.success) {
      setError('Enter a brand name of 80 characters or fewer.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const created = await api<{ slug: string }>('/api/workspaces', {
        method: 'POST',
        body: JSON.stringify(parsed.data),
      });
      router.push(workspacePath(created.slug, landOn));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
      setBusy(false);
    }
  }

  return (
    <form method="post" onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {error ? <FormError>{error}</FormError> : null}
      <div className="flex flex-col gap-2">
        <Label htmlFor="brand-name">Brand name</Label>
        <Input id="brand-name" name="name" maxLength={80} autoComplete="off" required />
      </div>
      <Button type="submit" size="lg" disabled={busy || !ready}>
        {busy ? 'Creating…' : 'Create brand'}
      </Button>
    </form>
  );
}
