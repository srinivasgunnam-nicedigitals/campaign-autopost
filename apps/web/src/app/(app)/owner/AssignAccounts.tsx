'use client';

import type { WorkspaceSummary } from '@cap/shared';
import { useRouter } from 'next/navigation';
import { useId, useState } from 'react';
import { FormError } from '@/components/auth/FormError';
import { SettingsCard, StatusLine } from '@/components/SettingsCard';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ApiError, api } from '@/lib/api';
import { assignedTo, type DiscoveredAsset, groupByPlatform } from '@/lib/settings';
import { useHydrated } from '@/lib/use-hydrated';

type Brand = Pick<WorkspaceSummary, 'name' | 'slug'>;

/**
 * Gives a brand its Meta accounts. Saving replaces the brand's whole set, so picking a brand ticks
 * the accounts it already holds: what is left ticked on Save is exactly what the brand ends with.
 * An account another brand holds is refused by the API, and its message is shown as it comes.
 */
export function AssignAccounts({
  assets,
  loadError,
  brands,
}: {
  assets: DiscoveredAsset[];
  loadError: string | null;
  brands: Brand[];
}) {
  const router = useRouter();
  const [slug, setSlug] = useState<string>('');
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const hydrated = useHydrated();
  const brandLabelId = useId();
  const brand = brands.find((b) => b.slug === slug);

  function pickBrand(next: string) {
    setSlug(next);
    setChosen(assignedTo(assets, next));
    setError(null);
    setNotice(null);
  }

  function toggle(externalId: string, on: boolean) {
    setChosen((prev) => {
      const next = new Set(prev);
      if (on) next.add(externalId);
      else next.delete(externalId);
      return next;
    });
  }

  async function save() {
    if (!brand) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const saved = await api<unknown[]>(
        `/api/workspaces/${encodeURIComponent(brand.slug)}/accounts`,
        { method: 'PUT', body: JSON.stringify({ externalIds: [...chosen] }) },
      );
      const n = saved.length;
      setNotice(`Saved. ${brand.name} now has ${n} ${n === 1 ? 'account' : 'accounts'}.`);
      // Refresh each account's "current brand" from the server.
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingsCard title="Assign accounts">
      <p className="text-sm text-muted-foreground">
        Choose a brand, tick the accounts it posts to, then save. An account belongs to one brand at
        a time.
      </p>
      {loadError ? (
        <FormError>{loadError}</FormError>
      ) : assets.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Meta didn't return any accounts for our connection.
        </p>
      ) : (
        <>
          <div className="flex flex-col gap-2">
            <Label id={brandLabelId}>Brand</Label>
            <Select value={slug} onValueChange={pickBrand} disabled={!hydrated}>
              <SelectTrigger aria-labelledby={brandLabelId} className="max-w-sm">
                <SelectValue placeholder="Choose a brand" />
              </SelectTrigger>
              <SelectContent>
                {brands.map((b) => (
                  <SelectItem key={b.slug} value={b.slug}>
                    {b.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {groupByPlatform(assets).map((group) => (
            <fieldset key={group.platform} className="flex flex-col">
              <legend className="pb-1 text-sm font-semibold">{group.label}</legend>
              {group.items.map((a) => (
                <label
                  key={`${a.platform}|${a.externalId}`}
                  className="flex min-h-11 cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 border-t border-muted py-2 text-sm has-[:disabled]:cursor-default"
                >
                  <input
                    type="checkbox"
                    className="size-5 shrink-0 accent-primary"
                    checked={chosen.has(a.externalId)}
                    disabled={!brand || busy || !hydrated}
                    onChange={(e) => toggle(a.externalId, e.target.checked)}
                  />
                  <span className="min-w-0 flex-[1_1_160px]">{a.displayName}</span>
                  <span className="text-muted-foreground">
                    {a.assignedWorkspace ? a.assignedWorkspace.name : 'Not assigned'}
                  </span>
                </label>
              ))}
            </fieldset>
          ))}
          {error ? <FormError>{error}</FormError> : null}
          <Button
            className="self-start"
            onClick={() => void save()}
            disabled={!brand || busy || !hydrated}
          >
            {busy ? 'Saving…' : 'Save'}
          </Button>
          <StatusLine>{notice}</StatusLine>
        </>
      )}
    </SettingsCard>
  );
}
