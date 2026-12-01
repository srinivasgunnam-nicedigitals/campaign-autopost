'use client';

import { useRouter } from 'next/navigation';
import { type FormEvent, useId, useState } from 'react';
import { FormError } from '@/components/auth/FormError';
import { SettingsCard } from '@/components/SettingsCard';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ApiError, api } from '@/lib/api';
import { type ConnectionStatus, formatLongDate } from '@/lib/settings';
import { useHydrated } from '@/lib/use-hydrated';

/**
 * Our Meta system user's access key. Once saved it is never shown again, here or anywhere: the
 * card says when it was connected and under which label, and "Replace access key" asks for a new
 * one. The key goes to the API in the request body only, never in a URL: the form is a POST and
 * cannot submit before React takes over (its button stays disabled until then).
 */
export function ConnectMeta({ initial }: { initial: ConnectionStatus }) {
  const router = useRouter();
  const [status, setStatus] = useState(initial);
  const [editing, setEditing] = useState(!initial.connected);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const hydrated = useHydrated();
  const labelId = useId();
  const keyId = useId();

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const label = String(data.get('label') ?? '').trim();
    const token = String(data.get('token') ?? '').trim();
    if (!label || !token) {
      setError('Enter a label and the access key.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const saved = await api<{ label: string; connectedAt: string }>('/api/meta/connection', {
        method: 'PUT',
        body: JSON.stringify({ token, label }),
      });
      form.reset();
      setStatus({ connected: true, ...saved });
      setEditing(false);
      // The accounts this key can reach are listed by the server render below.
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingsCard title="Connect Meta">
      {status.connected ? (
        <div className="flex flex-col gap-1 text-sm">
          <p className="font-medium text-[#166534]">
            Connected on {formatLongDate(status.connectedAt)}
          </p>
          <p className="text-muted-foreground">
            Label: <span className="text-foreground">{status.label}</span>
          </p>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          Paste the access key of our Meta system user. We check it with Meta, store it encrypted
          and never show it again.
        </p>
      )}
      {editing ? (
        <form method="post" onSubmit={onSubmit} noValidate className="flex flex-col gap-3">
          {error ? <FormError>{error}</FormError> : null}
          <div className="flex flex-col gap-2">
            <Label htmlFor={labelId}>Label</Label>
            <Input
              id={labelId}
              name="label"
              maxLength={100}
              autoComplete="off"
              defaultValue={status.connected ? status.label : ''}
              placeholder="For example: Main system user"
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor={keyId}>Access key</Label>
            <Input
              id={keyId}
              name="token"
              type="password"
              autoComplete="off"
              spellCheck={false}
              maxLength={2000}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busy || !hydrated}>
              {busy ? 'Checking with Meta…' : 'Connect Meta'}
            </Button>
            {status.connected ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setEditing(false);
                  setError(null);
                }}
              >
                Cancel
              </Button>
            ) : null}
          </div>
        </form>
      ) : (
        <Button
          type="button"
          variant="ghost"
          className="self-start px-0 font-medium text-[#1D4ED8] underline underline-offset-2 hover:bg-transparent hover:text-[#1E3A8A]"
          onClick={() => setEditing(true)}
          disabled={!hydrated}
        >
          Replace access key
        </Button>
      )}
    </SettingsCard>
  );
}
