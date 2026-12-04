'use client';

import type { AccountCheckResult } from '@cap/shared';
import Link from 'next/link';
import { useState } from 'react';
import { FormError } from '@/components/auth/FormError';
import { SettingsCard } from '@/components/SettingsCard';
import { Button } from '@/components/ui/button';
import { ApiError, api } from '@/lib/api';
import { OWNER_PATH } from '@/lib/nav';
import { type BrandAccount, PLATFORM_NAME } from '@/lib/settings';
import { useHydrated } from '@/lib/use-hydrated';

const OK = 'text-ok-foreground';
const PROBLEM = 'text-warn-foreground';

/**
 * The brand's Meta accounts and the one button that proves we can post to them. Shown to people
 * with brand settings (admins and the Owner); only the Owner connects or removes accounts, on the
 * Owner tools page.
 */
export function AccountsSection({
  slug,
  accounts,
  isOwner,
}: {
  slug: string;
  accounts: BrandAccount[];
  isOwner: boolean;
}) {
  const [results, setResults] = useState<AccountCheckResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const hydrated = useHydrated();

  async function check() {
    setBusy(true);
    setError(null);
    try {
      setResults(
        await api<AccountCheckResult>(
          `/api/workspaces/${encodeURIComponent(slug)}/accounts/check`,
          { method: 'POST' },
        ),
      );
    } catch (err) {
      setResults(null);
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingsCard title="Connected accounts">
      {accounts.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No accounts are connected to this brand yet.
        </p>
      ) : (
        <ul className="flex flex-col">
          {accounts.map((a) => (
            <li
              key={`${a.platform}|${a.externalId}`}
              className="flex flex-wrap items-center gap-3 border-t border-muted py-2.5 text-sm"
            >
              <span className="min-w-0 flex-[1_1_200px]">
                <strong>{PLATFORM_NAME[a.platform]}</strong> · {a.displayName}
              </span>
            </li>
          ))}
        </ul>
      )}
      {error ? <FormError>{error}</FormError> : null}
      <div role="status" className="empty:hidden">
        {results ? (
          results.length === 0 ? (
            <p className="text-sm text-muted-foreground">There was nothing to check.</p>
          ) : (
            <ul className="flex flex-col gap-1 text-sm">
              {results.map((r, i) => (
                // A brand can hold two accounts on one platform, so the index keeps keys unique.
                // biome-ignore lint/suspicious/noArrayIndexKey: results have no id and never reorder
                <li key={`${r.platform}-${i}`} className={r.ok ? OK : PROBLEM}>
                  {PLATFORM_NAME[r.platform]}: {r.message}
                </li>
              ))}
            </ul>
          )
        ) : null}
      </div>
      {accounts.length > 0 ? (
        <Button className="self-start" onClick={() => void check()} disabled={busy || !hydrated}>
          {busy ? 'Checking…' : 'Check connection'}
        </Button>
      ) : null}
      <p className="text-[13px] text-muted-foreground">
        {isOwner ? (
          <>
            Connect or remove accounts in{' '}
            <Link
              href={OWNER_PATH}
              className="inline-flex min-h-11 items-center font-semibold text-foreground hover:underline"
            >
              Owner tools
            </Link>
            .
          </>
        ) : (
          'Only the Owner can connect or remove accounts.'
        )}
      </p>
    </SettingsCard>
  );
}
