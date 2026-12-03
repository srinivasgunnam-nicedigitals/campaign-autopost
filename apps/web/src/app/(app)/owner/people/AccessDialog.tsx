'use client';

import {
  type BrandAccess,
  InvitePersonBody,
  type PeopleList,
  type PersonBrand,
  ROLES,
  type Role,
} from '@cap/shared';
import { type FormEvent, useId, useState } from 'react';
import { FormError } from '@/components/auth/FormError';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ApiError, api } from '@/lib/api';
import { inviteSentMessage, ROLE_LABEL } from '@/lib/settings';

/** Who the dialog is for: nobody yet (an invite), or a person whose access is being edited. */
export type Subject = null | { userId: string; email: string; brands: PersonBrand[] };

type Reply = { result?: 'added' | 'invited'; email?: string; emailQueued?: boolean };

export function AccessDialog({
  subject,
  brands,
  onClose,
  onDone,
}: {
  subject: Subject;
  brands: PeopleList['brands'];
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [email, setEmail] = useState('');
  const [chosen, setChosen] = useState<Record<string, Role>>(() =>
    Object.fromEntries((subject?.brands ?? []).map((b) => [b.workspaceId, b.role])),
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const emailId = useId();
  const idBase = useId();

  const tick = (id: string, on: boolean) =>
    setChosen((now) => {
      const { [id]: _removed, ...rest } = now;
      return on ? { ...rest, [id]: 'creator' } : rest;
    });

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const list: BrandAccess[] = Object.entries(chosen).map(([workspaceId, role]) => ({
      workspaceId,
      role,
    }));
    const invite = subject ? null : InvitePersonBody.safeParse({ email, brands: list });
    if (invite && !invite.success) {
      setError('Enter an email address, like name@example.com, and tick at least one brand.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (subject) {
        await api(`/api/people/${subject.userId}/access`, {
          method: 'PUT',
          body: JSON.stringify({ brands: list }),
        });
        onDone(`Saved access for ${subject.email}.`);
      } else {
        const res = await api<Reply>('/api/people/invites', {
          method: 'POST',
          body: JSON.stringify(invite?.data),
        });
        onDone(
          res.result === 'added'
            ? `${res.email} already has an account. They have the brands now.`
            : inviteSentMessage(res.email ?? email, res.emailQueued === true),
        );
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <div className="flex flex-col gap-1.5">
          <DialogTitle>{subject ? 'Edit access' : 'Invite person'}</DialogTitle>
          <DialogDescription>
            {subject
              ? `Brands for ${subject.email}. Changes apply straight away.`
              : 'A new person gets an email with a link that works for 7 days.'}
          </DialogDescription>
        </div>
        <form method="post" onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
          {error ? <FormError>{error}</FormError> : null}
          {subject ? null : (
            <div className="flex flex-col gap-2">
              <Label htmlFor={emailId}>Email</Label>
              <Input
                id={emailId}
                type="email"
                autoComplete="off"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
          )}
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm font-medium">Brands</legend>
            {brands.length === 0 ? (
              <p className="text-sm text-muted-foreground">Create a brand in Owner tools first.</p>
            ) : null}
            {brands.map((b) => {
              const role = chosen[b.workspaceId];
              return (
                <div
                  key={b.workspaceId}
                  className="flex flex-wrap items-center justify-between gap-2"
                >
                  <label
                    htmlFor={`${idBase}-${b.workspaceId}`}
                    className="flex min-h-11 min-w-0 items-center gap-2 text-sm"
                  >
                    <input
                      id={`${idBase}-${b.workspaceId}`}
                      type="checkbox"
                      checked={role !== undefined}
                      onChange={(e) => tick(b.workspaceId, e.target.checked)}
                    />
                    <span className="truncate">{b.name}</span>
                  </label>
                  <Select
                    value={role ?? 'creator'}
                    onValueChange={(v) =>
                      setChosen((now) => ({ ...now, [b.workspaceId]: v as Role }))
                    }
                    disabled={role === undefined}
                  >
                    <SelectTrigger className="w-40" aria-label={`Role in ${b.name}`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {ROLES.map((r) => (
                        <SelectItem key={r} value={r}>
                          {ROLE_LABEL[r]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              );
            })}
          </fieldset>
          <div className="flex flex-wrap justify-end gap-2">
            <DialogClose asChild>
              <Button type="button" variant="outline">
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" disabled={busy}>
              {busy ? 'Saving…' : subject ? 'Save access' : 'Send invite'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
