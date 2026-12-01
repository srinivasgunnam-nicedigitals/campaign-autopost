'use client';

import { CreateWorkspaceBody } from '@cap/shared';
import { useRouter } from 'next/navigation';
import { type FormEvent, useId, useState } from 'react';
import { FormError } from '@/components/auth/FormError';
import { SettingsCard, StatusLine } from '@/components/SettingsCard';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ApiError, api } from '@/lib/api';
import { useHydrated } from '@/lib/use-hydrated';

/** The brand's name, for people with brand settings. The address (slug) stays as it was. */
export function BrandSection({ slug, name }: { slug: string; name: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const hydrated = useHydrated();
  const nameId = useId();

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // The same rule as creating a brand.
    const parsed = CreateWorkspaceBody.safeParse({
      name: new FormData(event.currentTarget).get('name'),
    });
    if (!parsed.success) {
      setError('Enter a brand name of 80 characters or fewer.');
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await api(`/api/workspaces/${encodeURIComponent(slug)}`, {
        method: 'PATCH',
        body: JSON.stringify({ name: parsed.data.name }),
      });
      setNotice('Saved.');
      // The heading and the brand switcher show the name too.
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingsCard title="Brand">
      <form method="post" onSubmit={onSubmit} noValidate className="flex flex-col gap-3">
        {error ? <FormError>{error}</FormError> : null}
        <div className="flex flex-col gap-2">
          <Label htmlFor={nameId}>Brand name</Label>
          <Input id={nameId} name="name" defaultValue={name} maxLength={80} autoComplete="off" />
        </div>
        <Button type="submit" variant="outline" className="self-start" disabled={busy || !hydrated}>
          {busy ? 'Saving…' : 'Save name'}
        </Button>
        <StatusLine>{notice}</StatusLine>
      </form>
    </SettingsCard>
  );
}
