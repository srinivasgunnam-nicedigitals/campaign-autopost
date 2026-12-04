'use client';

import { BrandProfileBody } from '@cap/shared';
import { type FormEvent, useState } from 'react';
import { FormError } from '@/components/auth/FormError';
import { Field } from '@/components/posts/Field';
import { SettingsCard, StatusLine } from '@/components/SettingsCard';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { ApiError, api } from '@/lib/api';
import { toHashtags, toList } from '@/lib/posts';
import { useHydrated } from '@/lib/use-hydrated';

// Past posts are long and contain commas, so a line of dashes separates them.
const BETWEEN = '\n---\n';

export function BrandVoiceSection({ slug, profile }: { slug: string; profile: BrandProfileBody }) {
  const hydrated = useHydrated();
  const [voice, setVoice] = useState(profile.voice);
  const [banned, setBanned] = useState(profile.bannedWords.join(', '));
  const [tags, setTags] = useState(profile.brandHashtags.join(' '));
  const [best, setBest] = useState(profile.bestPosts.join(BETWEEN));
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = BrandProfileBody.safeParse({
      voice,
      bannedWords: toList(banned),
      brandHashtags: toHashtags(tags),
      bestPosts: best
        .split(/^\s*---\s*$/m)
        .map((s) => s.trim())
        .filter(Boolean),
    });
    setNotice(null);
    if (!parsed.success) {
      setError('Use at most 5 brand hashtags, 100 words to avoid and 10 past posts.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api(`/api/workspaces/${encodeURIComponent(slug)}/brand-profile`, {
        method: 'PUT',
        body: JSON.stringify(parsed.data),
      });
      setNotice('Saved.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingsCard title="Brand voice">
      <form method="post" onSubmit={onSubmit} noValidate className="flex flex-col gap-3">
        {error ? <FormError>{error}</FormError> : null}
        <Field label="How this brand sounds">
          {(id) => (
            <Textarea
              id={id}
              rows={3}
              placeholder="For example: warm, simple, a little playful. Never pushy."
              disabled={!hydrated}
              value={voice}
              onChange={(e) => setVoice(e.target.value)}
            />
          )}
        </Field>
        <Field label="Words to avoid" hint="Separate with commas.">
          {(id) => (
            <Input
              id={id}
              disabled={!hydrated}
              value={banned}
              placeholder="For example: cheap, guaranteed"
              onChange={(e) => setBanned(e.target.value)}
            />
          )}
        </Field>
        <Field label="Brand hashtags" hint="Always kept on Instagram posts.">
          {(id) => (
            <Input
              id={id}
              disabled={!hydrated}
              value={tags}
              placeholder="For example: #AiVastra #VirtualTryOn"
              onChange={(e) => setTags(e.target.value)}
            />
          )}
        </Field>
        <Field label="Past posts that did well" hint="Put a line with --- between posts.">
          {(id) => (
            <Textarea
              id={id}
              rows={5}
              placeholder="Paste a caption, then a line with ---, then the next one"
              disabled={!hydrated}
              value={best}
              onChange={(e) => setBest(e.target.value)}
            />
          )}
        </Field>
        <Button type="submit" variant="outline" className="self-start" disabled={busy || !hydrated}>
          {busy ? 'Saving…' : 'Save brand voice'}
        </Button>
        <StatusLine>{notice}</StatusLine>
      </form>
    </SettingsCard>
  );
}
