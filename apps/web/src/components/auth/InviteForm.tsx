'use client';

import { AcceptInviteBody, type Me, type Role } from '@cap/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type FormEvent, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ApiError, api } from '@/lib/api';
import { listNames, ROLE_LABEL } from '@/lib/settings';
import { FormError } from './FormError';

interface InvitePreview {
  email: string;
  kind: 'owner' | 'brands';
  brands: { name: string; role: Role }[];
}

const EXPIRED = 'This invite link has expired or was already used';
const PASSWORD_RULE = 'At least 10 characters.';

type State =
  | { kind: 'loading' }
  | { kind: 'expired' }
  | { kind: 'failed'; message: string }
  // signedIn: already logged in as the invited address, so no name or password is needed.
  | { kind: 'ready'; invite: InvitePreview; signedIn: boolean };

/**
 * The token stays in the URL the person already has. It is sent only to our own API and is
 * never logged, stored or put anywhere else (the page also sends no Referer).
 */
export function InviteForm({ token }: { token: string }) {
  const router = useRouter();
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [error, setError] = useState<string | null>(null);
  const [loginRequired, setLoginRequired] = useState(false);
  const [busy, setBusy] = useState(false);
  const path = `/api/invites/${encodeURIComponent(token)}`;

  useEffect(() => {
    let live = true;
    // Not being logged in is the usual case here, so a failed /me just means "not signed in".
    const me = api<Me>('/api/me').catch(() => null);
    api<InvitePreview>(path)
      .then(async (invite) => {
        const signedIn = (await me)?.email.toLowerCase() === invite.email.toLowerCase();
        if (live) setState({ kind: 'ready', invite, signedIn });
      })
      .catch((err: unknown) => {
        if (!live) return;
        if (err instanceof ApiError && err.code === 'invite_expired') {
          setState({ kind: 'expired' });
        } else {
          setState({
            kind: 'failed',
            message: err instanceof ApiError ? err.message : 'Something went wrong.',
          });
        }
      });
    return () => {
      live = false;
    };
  }, [path]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    let body = {};
    if (!(state.kind === 'ready' && state.signedIn)) {
      const data = new FormData(event.currentTarget);
      const parsed = AcceptInviteBody.safeParse({
        name: data.get('name'),
        password: data.get('password'),
      });
      if (!parsed.success) {
        setError('Please enter your name and a password of at least 10 characters.');
        return;
      }
      body = parsed.data;
    }
    setBusy(true);
    setError(null);
    setLoginRequired(false);
    try {
      await api(`${path}/accept`, { method: 'POST', body: JSON.stringify(body) });
      router.replace('/');
      router.refresh();
    } catch (err) {
      setBusy(false);
      if (err instanceof ApiError && err.code === 'invite_expired') {
        setState({ kind: 'expired' });
        return;
      }
      setLoginRequired(err instanceof ApiError && err.code === 'login_required');
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    }
  }

  if (state.kind === 'loading') {
    return (
      <Card aria-busy="true">
        <CardDescription>Checking your invite…</CardDescription>
      </Card>
    );
  }
  if (state.kind === 'expired' || state.kind === 'failed') {
    return (
      <Card>
        <CardHeader>
          <CardTitle>
            {state.kind === 'expired' ? EXPIRED : 'We could not open this invite'}
          </CardTitle>
          <CardDescription>
            {state.kind === 'expired'
              ? 'Ask the person who invited you to send a new one.'
              : state.message}
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const { invite, signedIn } = state;
  const loginHref = `/login?next=${encodeURIComponent(`/invite/${token}`)}`;
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          {invite.kind === 'owner'
            ? "You're invited as an Owner"
            : invite.brands.length > 0
              ? `You're invited to ${listNames(invite.brands.map((x) => x.name))}`
              : "You're invited"}
        </CardTitle>
        <CardDescription>
          {invite.brands.length > 0
            ? `You'll join ${listNames(
                invite.brands.map((x) => `${x.name} as ${ROLE_LABEL[x.role]}`),
              )}, with the email ${invite.email}.`
            : `For the email ${invite.email}.`}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form method="post" onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
          {error ? (
            <FormError>
              {error}
              {loginRequired ? (
                <>
                  {' '}
                  <Link href={loginHref} className="font-semibold underline">
                    Log in
                  </Link>
                </>
              ) : null}
            </FormError>
          ) : null}
          {signedIn ? null : (
            <>
              <div className="flex flex-col gap-2">
                <Label htmlFor="name">Your name</Label>
                <Input id="name" name="name" autoComplete="name" maxLength={80} required />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="password">Choose a password</Label>
                <Input
                  id="password"
                  name="password"
                  type="password"
                  autoComplete="new-password"
                  minLength={10}
                  aria-describedby="password-rule"
                  required
                />
                <p id="password-rule" className="text-sm text-muted-foreground">
                  {PASSWORD_RULE}
                </p>
              </div>
            </>
          )}
          <Button type="submit" size="lg" disabled={busy}>
            {busy ? 'Setting up…' : 'Accept invite'}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
