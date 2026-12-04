'use client';

import { type Campaign, CampaignBody } from '@cap/shared';
import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { FormError } from '@/components/auth/FormError';
import { Field } from '@/components/posts/Field';
import { SettingsCard, StatusLine } from '@/components/SettingsCard';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ApiError, api } from '@/lib/api';
import { toHashtags } from '@/lib/posts';
import { useHydrated } from '@/lib/use-hydrated';

const FIELDS = [
  ['name', 'Campaign name'],
  ['goal', 'Goal'],
  ['offer', 'Offer', 'For example: 30% off'],
  ['audience', 'Who it is for'],
  ['cta', 'Call to action'],
  ['link', 'Link', 'https://…', 'Starts with https://'],
  ['hashtags', 'Campaign hashtags'],
] as const;
type Draft = Record<(typeof FIELDS)[number][0], string>;

const EMPTY: Draft = {
  name: '',
  goal: '',
  offer: '',
  audience: '',
  cta: '',
  link: '',
  hashtags: '',
};

export function CampaignsSection({ slug, campaigns }: { slug: string; campaigns: Campaign[] }) {
  const router = useRouter();
  const hydrated = useHydrated();
  // null: the form is closed. id null: a new campaign.
  const [editing, setEditing] = useState<{ id: string | null; draft: Draft } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing) return;
    const parsed = CampaignBody.safeParse({
      ...editing.draft,
      link: editing.draft.link.trim(),
      hashtags: toHashtags(editing.draft.hashtags),
    });
    if (!parsed.success) {
      setError('Enter a name, a full web address for the link, and at most 5 hashtags.');
      return;
    }
    setBusy(true);
    setError(null);
    const base = `/api/workspaces/${encodeURIComponent(slug)}/campaigns`;
    try {
      await api(editing.id ? `${base}/${editing.id}` : base, {
        method: editing.id ? 'PATCH' : 'POST',
        body: JSON.stringify(parsed.data),
      });
      setNotice('Saved.');
      setEditing(null);
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  const open = (id: string | null, draft: Draft) => {
    setError(null);
    setNotice(null);
    setEditing({ id, draft });
  };

  return (
    <SettingsCard
      title="Campaigns"
      action={
        editing ? null : (
          <Button
            type="button"
            variant="outline"
            disabled={!hydrated}
            onClick={() => open(null, EMPTY)}
          >
            New campaign
          </Button>
        )
      }
    >
      {campaigns.length === 0 && !editing ? (
        <p className="text-sm text-muted-foreground">No campaigns yet.</p>
      ) : null}
      <ul className="flex flex-col divide-y divide-border">
        {campaigns.map((c) => (
          <li key={c.id} className="flex items-center justify-between gap-3 py-2 text-sm">
            <span className="min-w-0 truncate">
              {c.name}
              {c.offer ? <span className="text-muted-foreground"> · {c.offer}</span> : null}
            </span>
            <Button
              type="button"
              variant="ghost"
              disabled={!hydrated}
              onClick={() => open(c.id, { ...c, hashtags: c.hashtags.join(' ') })}
            >
              Edit
            </Button>
          </li>
        ))}
      </ul>
      {editing ? (
        <form method="post" onSubmit={onSubmit} noValidate className="flex flex-col gap-3">
          {error ? <FormError>{error}</FormError> : null}
          {FIELDS.map(([key, label, placeholder, hint]) => (
            <Field key={key} label={label} hint={hint}>
              {(id) => (
                <Input
                  id={id}
                  placeholder={placeholder}
                  value={editing.draft[key]}
                  onChange={(e) =>
                    setEditing({ ...editing, draft: { ...editing.draft, [key]: e.target.value } })
                  }
                />
              )}
            </Field>
          ))}
          <div className="flex gap-3">
            <Button type="submit" variant="outline" disabled={busy}>
              {busy ? 'Saving…' : 'Save campaign'}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setEditing(null)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : null}
      <StatusLine>{notice}</StatusLine>
    </SettingsCard>
  );
}
