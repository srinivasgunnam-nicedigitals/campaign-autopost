'use client';

import type { PeopleList, PersonBrand } from '@cap/shared';
import { useRouter } from 'next/navigation';
import { type ReactNode, useState } from 'react';
import { FormError } from '@/components/auth/FormError';
import { StatusLine } from '@/components/SettingsCard';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ApiError, api } from '@/lib/api';
import { inviteSentMessage, ROLE_LABEL } from '@/lib/settings';
import { useHydrated } from '@/lib/use-hydrated';
import { AccessDialog, type Subject } from './AccessDialog';

const brandsText = (brands: PersonBrand[]) =>
  brands.length === 0
    ? 'No brands'
    : brands.map((b) => `${b.name}: ${ROLE_LABEL[b.role]}`).join(' · ');

const invitedText = (brands: PersonBrand[]) =>
  brands.length === 0
    ? 'Invited: no brands'
    : `Invited: ${brands.map((b) => `${b.name} (${ROLE_LABEL[b.role]})`).join(', ')}`;

function Row({
  title,
  detail,
  access,
  children,
}: {
  title: string;
  detail: string;
  access: string;
  children?: ReactNode;
}) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 border-t border-muted py-3 text-sm">
      <span className="flex min-w-0 flex-[1_1_240px] flex-col">
        <span className="truncate font-semibold">{title}</span>
        {detail ? <span className="truncate text-xs text-muted-foreground">{detail}</span> : null}
        <span className="break-words text-muted-foreground">{access}</span>
      </span>
      <span className="flex flex-wrap gap-2">{children}</span>
    </li>
  );
}

export function People({ list }: { list: PeopleList }) {
  const router = useRouter();
  const hydrated = useHydrated();
  // undefined: the dialog is closed.
  const [subject, setSubject] = useState<Subject | undefined>(undefined);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const open = (next: Subject) => {
    setNotice(null);
    setError(null);
    setSubject(next);
  };

  async function run(action: () => Promise<string>) {
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      setNotice(await action());
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
      router.refresh();
    }
  }

  const resend = (id: string, email: string) =>
    run(async () => {
      const res = await api<{ emailQueued: boolean }>(`/api/people/invites/${id}/resend`, {
        method: 'POST',
      });
      return inviteSentMessage(email, res.emailQueued);
    });

  const cancel = (id: string, email: string) => {
    if (!window.confirm(`Cancel the invite for ${email}?`)) return;
    void run(async () => {
      await api(`/api/people/invites/${id}`, { method: 'DELETE' });
      return `Cancelled the invite for ${email}.`;
    });
  };

  return (
    <Card className="gap-3 px-6 py-5">
      <div className="flex justify-end">
        <Button type="button" size="lg" disabled={!hydrated} onClick={() => open(null)}>
          Invite person
        </Button>
      </div>
      {error ? <FormError>{error}</FormError> : null}
      <StatusLine>{notice}</StatusLine>
      <ul aria-label="People" className="flex flex-col">
        {list.people.map((p) => (
          <Row
            key={p.userId}
            title={p.name ?? p.email}
            detail={p.name ? p.email : ''}
            access={p.isOwner ? 'Owner, all brands' : brandsText(p.brands)}
          >
            {p.isOwner ? null : (
              <Button
                type="button"
                variant="outline"
                disabled={!hydrated}
                aria-label={`Edit access for ${p.email}`}
                onClick={() => open(p)}
              >
                Edit access
              </Button>
            )}
          </Row>
        ))}
        {list.invites.map((i) => (
          <Row key={i.id} title={i.email} detail="" access={invitedText(i.brands)}>
            <Button
              type="button"
              variant="outline"
              disabled={busy || !hydrated}
              aria-label={`Send the invite to ${i.email} again`}
              onClick={() => void resend(i.id, i.email)}
            >
              Send again
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={busy || !hydrated}
              aria-label={`Cancel the invite for ${i.email}`}
              onClick={() => cancel(i.id, i.email)}
            >
              Cancel
            </Button>
          </Row>
        ))}
      </ul>
      {subject !== undefined ? (
        <AccessDialog
          subject={subject}
          brands={list.brands}
          onClose={() => setSubject(undefined)}
          onDone={(message) => {
            setSubject(undefined);
            setNotice(message);
            router.refresh();
          }}
        />
      ) : null}
    </Card>
  );
}
