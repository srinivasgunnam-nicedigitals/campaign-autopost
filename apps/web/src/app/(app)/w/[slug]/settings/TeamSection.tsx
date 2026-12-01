'use client';

import { InviteBody, ROLES, type Role } from '@cap/shared';
import { type FormEvent, useId, useState } from 'react';
import { FormError } from '@/components/auth/FormError';
import { SettingsCard, StatusLine } from '@/components/SettingsCard';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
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
import { Switch } from '@/components/ui/switch';
import { ApiError, api } from '@/lib/api';
import { inviteSentMessage, type Member, ROLE_LABEL, roleChangedMessage } from '@/lib/settings';
import { useHydrated } from '@/lib/use-hydrated';

const messageOf = (err: unknown) =>
  err instanceof ApiError ? err.message : 'Something went wrong. Please try again.';

function RoleSelect({
  value,
  onChange,
  disabled,
  ...aria
}: {
  value: Role;
  onChange: (role: Role) => void;
  disabled?: boolean;
  'aria-label'?: string;
  'aria-labelledby'?: string;
}) {
  return (
    <Select value={value} onValueChange={(v) => onChange(v as Role)} disabled={disabled}>
      <SelectTrigger className="w-40" {...aria}>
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
  );
}

function InviteDialog({ slug, onSent }: { slug: string; onSent: (message: string) => void }) {
  const [open, setOpen] = useState(false);
  const [role, setRole] = useState<Role>('creator');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const hydrated = useHydrated();
  const emailId = useId();
  const roleLabelId = useId();

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = InviteBody.safeParse({
      email: new FormData(event.currentTarget).get('email'),
      role,
    });
    if (!parsed.success) {
      setError('Enter an email address, like name@example.com.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ email: string; emailQueued: boolean }>(
        `/api/workspaces/${encodeURIComponent(slug)}/invites`,
        { method: 'POST', body: JSON.stringify(parsed.data) },
      );
      setOpen(false);
      setRole('creator');
      onSent(inviteSentMessage(res.email, res.emailQueued));
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setError(null);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" disabled={!hydrated}>
          Invite by email
        </Button>
      </DialogTrigger>
      <DialogContent>
        <div className="flex flex-col gap-1.5">
          <DialogTitle>Invite by email</DialogTitle>
          <DialogDescription>
            They get an email with a link to join this brand. The link works for 7 days.
          </DialogDescription>
        </div>
        <form method="post" onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
          {error ? <FormError>{error}</FormError> : null}
          <div className="flex flex-col gap-2">
            <Label htmlFor={emailId}>Email</Label>
            <Input id={emailId} name="email" type="email" autoComplete="off" required />
          </div>
          <div className="flex flex-col gap-2">
            <Label id={roleLabelId}>Role</Label>
            <RoleSelect value={role} onChange={setRole} aria-labelledby={roleLabelId} />
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <DialogClose asChild>
              <Button type="button" variant="outline">
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" disabled={busy}>
              {busy ? 'Sending…' : 'Send invite'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The brand's team. Everyone sees who is in it; people who may manage the team (admins and the
 * Owner) also get a role picker per person and the invite dialog. The Owner alone gets the
 * self-approval switch. The API checks each of these again.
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
  const [roles, setRoles] = useState<Record<string, Role>>(() =>
    Object.fromEntries(members.map((m) => [m.userId, m.role])),
  );
  const [allowSelf, setAllowSelf] = useState(selfApproval?.allowed ?? false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const hydrated = useHydrated();
  const switchId = useId();
  const base = `/api/workspaces/${encodeURIComponent(slug)}`;

  async function changeRole(member: Member, role: Role) {
    const previous = roles[member.userId] ?? member.role;
    if (role === previous) return;
    setRoles((r) => ({ ...r, [member.userId]: role }));
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await api(`${base}/members/${encodeURIComponent(member.userId)}`, {
        method: 'PATCH',
        body: JSON.stringify({ role }),
      });
      setNotice(roleChangedMessage(member.email, role));
    } catch (err) {
      // Put the picker back: the change did not happen.
      setRoles((r) => ({ ...r, [member.userId]: previous }));
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  async function changeSelfApproval(next: boolean) {
    setAllowSelf(next);
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await api(base, { method: 'PATCH', body: JSON.stringify({ allowSelfApproval: next }) });
      setNotice(
        next
          ? 'Creators can now approve their own posts.'
          : 'Creators now need someone else to approve their posts.',
      );
    } catch (err) {
      setAllowSelf(!next);
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingsCard
      title="Team"
      action={
        canManage ? (
          <InviteDialog
            slug={slug}
            onSent={(message) => {
              setError(null);
              setNotice(message);
            }}
          />
        ) : null
      }
    >
      {error ? <FormError>{error}</FormError> : null}
      {members.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nobody has joined this brand yet.</p>
      ) : (
        <ul className="flex flex-col">
          {members.map((m) => {
            const role = roles[m.userId] ?? m.role;
            return (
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
                {canManage ? (
                  <RoleSelect
                    value={role}
                    onChange={(r) => void changeRole(m, r)}
                    disabled={busy || !hydrated}
                    aria-label={`Role for ${m.email}`}
                  />
                ) : (
                  <span className="text-muted-foreground">{ROLE_LABEL[role]}</span>
                )}
              </li>
            );
          })}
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
          <Label htmlFor={switchId} className="text-[13px] font-normal leading-snug text-[#3F3F46]">
            Let creators approve their own posts
          </Label>
        </div>
      ) : null}
      <StatusLine>{notice}</StatusLine>
    </SettingsCard>
  );
}
