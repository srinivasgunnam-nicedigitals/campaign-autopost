'use client';

import Link from 'next/link';
import { useId, useState } from 'react';
import { FormError } from '@/components/auth/FormError';
import { SettingsCard, StatusLine } from '@/components/SettingsCard';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { ApiError, api } from '@/lib/api';
import { PEOPLE_PATH } from '@/lib/nav';
import { type Member, ROLE_LABEL } from '@/lib/settings';
import { useHydrated } from '@/lib/use-hydrated';

/**
 * The brand's team, as a list. Who is in it and with what role is changed on the Owner's People
 * screen. The Owner also gets the self-approval switch here, since it belongs to the brand.
 */
export function TeamSection({
  slug,
  members,
  canManage,
  selfApproval,
}: {
  slug: string;
  members: Member[];
  canManage: boolean;
  /** Present only for the Owner. */
  selfApproval: { allowed: boolean } | null;
}) {
  const [allowSelf, setAllowSelf] = useState(selfApproval?.allowed ?? false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const hydrated = useHydrated();
  const switchId = useId();

  async function changeSelfApproval(next: boolean) {
    setAllowSelf(next);
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await api(`/api/workspaces/${encodeURIComponent(slug)}`, {
        method: 'PATCH',
        body: JSON.stringify({ allowSelfApproval: next }),
      });
      setNotice(
        next
          ? 'Creators can now approve their own posts.'
          : 'Creators now need someone else to approve their posts.',
      );
    } catch (err) {
      setAllowSelf(!next);
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingsCard
      title="Team"
      action={
        canManage ? (
          <Link href={PEOPLE_PATH} className="flex min-h-11 items-center text-sm font-semibold">
            Manage in People
          </Link>
        ) : null
      }
    >
      {error ? <FormError>{error}</FormError> : null}
      {members.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No one else has joined yet. The Owner can open every brand.
        </p>
      ) : (
        <ul className="flex flex-col">
          {members.map((m) => (
            <li
              key={m.userId}
              className="flex flex-wrap items-center justify-between gap-3 border-t border-muted py-2.5 text-sm"
            >
              <span className="flex min-w-0 flex-col">
                <span className="truncate">{m.name ?? m.email}</span>
                {m.name ? (
                  <span className="truncate text-xs text-muted-foreground">{m.email}</span>
                ) : null}
              </span>
              <span className="text-muted-foreground">{ROLE_LABEL[m.role]}</span>
            </li>
          ))}
        </ul>
      )}
      {selfApproval ? (
        <div className="flex items-center gap-2 border-t border-muted pt-2">
          <Switch
            id={switchId}
            checked={allowSelf}
            onCheckedChange={(v) => void changeSelfApproval(v)}
            disabled={busy || !hydrated}
          />
          <Label htmlFor={switchId} className="text-[13px] font-normal leading-snug">
            Let creators approve their own posts
            <span className="text-muted-foreground">: {allowSelf ? 'On' : 'Off'}</span>
          </Label>
        </div>
      ) : null}
      <StatusLine>{notice}</StatusLine>
    </SettingsCard>
  );
}
