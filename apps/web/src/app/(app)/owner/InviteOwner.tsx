'use client';

import { InviteBody } from '@cap/shared';
import { type FormEvent, useId, useState } from 'react';
import { FormError } from '@/components/auth/FormError';
import { SettingsCard, StatusLine } from '@/components/SettingsCard';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ApiError, api } from '@/lib/api';
import { inviteSentMessage } from '@/lib/settings';
import { useHydrated } from '@/lib/use-hydrated';

const OwnerInviteBody = InviteBody.pick({ email: true });

/** Another Owner: someone who sees every brand and can use these tools. */
export function InviteOwner() {
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const hydrated = useHydrated();
  const emailId = useId();

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const parsed = OwnerInviteBody.safeParse({ email: new FormData(form).get('email') });
    if (!parsed.success) {
      setError('Enter an email address, like name@example.com.');
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api<{ email: string; emailQueued: boolean }>('/api/invites/owner', {
        method: 'POST',
        body: JSON.stringify(parsed.data),
      });
      setNotice(inviteSentMessage(res.email, res.emailQueued));
      form.reset();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingsCard title="Invite another Owner">
      <p className="text-sm text-muted-foreground">
        An Owner sees every brand, connects Meta and invites people. Only invite someone who runs
        the whole account.
      </p>
      <form method="post" onSubmit={onSubmit} noValidate className="flex flex-col gap-3">
        {error ? <FormError>{error}</FormError> : null}
        <div className="flex flex-col gap-2">
          <Label htmlFor={emailId}>Email</Label>
          <Input id={emailId} name="email" type="email" autoComplete="off" required />
        </div>
        <Button type="submit" className="self-start" disabled={busy || !hydrated}>
          {busy ? 'Sending…' : 'Send invite'}
        </Button>
        <StatusLine>{notice}</StatusLine>
      </form>
    </SettingsCard>
  );
}
