'use client';

import { type Campaign, POST_PLATFORMS, type PostDetail, type PostPlatform } from '@cap/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { FormError } from '@/components/auth/FormError';
import { Field } from '@/components/posts/Field';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { ApiError, api } from '@/lib/api';
import { postPath, workspacePath } from '@/lib/nav';
import { PLATFORM_LABEL } from '@/lib/posts';
import { useHydrated } from '@/lib/use-hydrated';
import { cn } from '@/lib/utils';

const NONE = 'none';

export function NewPostForm({
  slug,
  campaigns,
  aiEnabled,
  canManageCampaigns,
}: {
  slug: string;
  campaigns: Campaign[];
  aiEnabled: boolean;
  canManageCampaigns: boolean;
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [files, setFiles] = useState<File[]>([]);
  const [campaignId, setCampaignId] = useState(NONE);
  const [note, setNote] = useState('');
  const [platforms, setPlatforms] = useState<PostPlatform[]>([...POST_PLATFORMS]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Trying again after a failed upload continues the same post instead of making another.
  const created = useRef<{ id: string; uploaded: number } | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (files.length === 0) return setError('Choose a photo or video first.');
    if (platforms.length === 0) return setError('Choose where the post should go.');
    setError(null);
    const base = `/api/workspaces/${encodeURIComponent(slug)}/posts`;
    const body = JSON.stringify({
      campaignId: campaignId === NONE ? null : campaignId,
      note,
      platforms,
    });
    try {
      setBusy('Uploading…');
      if (!created.current) {
        const post = await api<PostDetail>(base, { method: 'POST', body });
        created.current = { id: post.id, uploaded: 0 };
      } else {
        await api(`${base}/${created.current.id}`, { method: 'PATCH', body });
      }
      const { id } = created.current;
      for (const file of files.slice(created.current.uploaded)) {
        const data = new FormData();
        data.append('file', file);
        await api(`${base}/${id}/media`, { method: 'POST', body: data });
        created.current.uploaded += 1;
      }
      // The post is saved by now, so a draft that cannot start is shown on the next screen.
      if (aiEnabled) await api(`${base}/${id}/draft`, { method: 'POST' }).catch(() => {});
      router.push(postPath(slug, id));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
      setBusy(null);
    }
  }

  // Local previews of what was chosen, freed when the choice changes.
  const [thumbs, setThumbs] = useState<(string | null)[]>([]);
  useEffect(() => {
    const urls = files.map((f) => (f.type.startsWith('image/') ? URL.createObjectURL(f) : null));
    setThumbs(urls);
    return () => {
      for (const url of urls) if (url) URL.revokeObjectURL(url);
    };
  }, [files]);

  const choose = (chosen: File[]) => {
    created.current = null;
    setFiles(chosen);
  };

  const toggle = (p: PostPlatform) =>
    setPlatforms((now) => (now.includes(p) ? now.filter((x) => x !== p) : [...now, p]));

  return (
    <form method="post" onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
      {error ? <FormError>{error}</FormError> : null}
      <ol aria-label="Steps" className="flex flex-wrap gap-2 text-sm">
        {['Add media', 'Check the drafts', 'Pick a time and send for approval'].map((step, i) => (
          <li
            key={step}
            aria-current={i === 0 ? 'step' : undefined}
            className={cn(
              'flex items-center gap-2 rounded-full bg-card px-3 py-1.5 text-muted-foreground',
              i === 0 && 'bg-info font-semibold text-info-foreground',
            )}
          >
            <span>{i + 1}</span>
            {step}
          </li>
        ))}
      </ol>
      <Card className="gap-3">
        <h2 className="font-display text-lg font-semibold">Photos or video</h2>
        <label
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            if (hydrated && busy === null) choose([...e.dataTransfer.files]);
          }}
          className="flex min-h-52 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-input border-dashed bg-field p-4 text-center text-sm text-muted-foreground focus-within:ring-2 focus-within:ring-ring hover:border-primary"
        >
          <span className="font-semibold text-foreground">
            {files.length > 0
              ? files.map((f) => f.name).join(', ')
              : 'Drop files here, or choose them from your computer'}
          </span>
          <span>One image, up to 10 for a carousel, or one video for a Reel</span>
          <span className={buttonVariants({ variant: 'outline' })}>Choose files</span>
          <input
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime"
            className="sr-only"
            disabled={!hydrated || busy !== null}
            onChange={(e) => choose([...(e.target.files ?? [])])}
          />
        </label>
        {thumbs.some(Boolean) ? (
          <ul aria-label="Chosen photos" className="flex flex-wrap gap-2">
            {thumbs.map((url, i) =>
              url ? (
                <li key={url}>
                  {/* biome-ignore lint/performance/noImgElement: a local preview, not a site asset */}
                  <img
                    src={url}
                    alt={files[i]?.name ?? ''}
                    className="h-24 w-20 rounded-[10px] object-cover"
                  />
                </li>
              ) : null,
            )}
          </ul>
        ) : null}
      </Card>
      <Card className="gap-4">
        <h2 className="font-display text-lg font-semibold">What is this post about?</h2>
        <Field
          label="Campaign"
          hint={
            <>
              The campaign holds the offer, audience, link and hashtags the AI uses.
              {canManageCampaigns ? (
                <>
                  {' '}
                  <Link href={`${workspacePath(slug, 'settings')}#campaigns`}>
                    Add campaigns in Settings
                  </Link>
                  .
                </>
              ) : null}
            </>
          }
        >
          {(id) => (
            <Select value={campaignId} onValueChange={setCampaignId} disabled={!hydrated}>
              <SelectTrigger id={id}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>No campaign</SelectItem>
                {campaigns.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </Field>
        <Field label="Anything special about this post? (optional)">
          {(id) => (
            <Textarea
              id={id}
              rows={3}
              maxLength={1000}
              disabled={!hydrated}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="For example: mention free delivery this weekend"
            />
          )}
        </Field>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-medium">Where should it go?</legend>
          <div className="flex flex-wrap gap-3">
            {POST_PLATFORMS.map((p) => (
              <label
                key={p}
                className="flex min-h-12 flex-1 cursor-pointer items-center justify-center gap-2 rounded-md border border-input px-4 text-sm font-semibold has-checked:border-primary has-checked:bg-info has-checked:text-info-foreground has-focus-visible:ring-2 has-focus-visible:ring-ring"
              >
                <input
                  type="checkbox"
                  className="peer sr-only"
                  disabled={!hydrated}
                  checked={platforms.includes(p)}
                  onChange={() => toggle(p)}
                />
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  className="invisible size-4 peer-checked:visible"
                >
                  <path d="m5 12 4 4L19 6" />
                </svg>
                {PLATFORM_LABEL[p]}
              </label>
            ))}
          </div>
        </fieldset>
      </Card>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <Link href={workspacePath(slug, 'home')} className="text-sm text-muted-foreground">
          Cancel
        </Link>
        <Button type="submit" size="lg" disabled={!hydrated || busy !== null}>
          {busy ?? (aiEnabled ? 'Write drafts with AI' : 'Continue')}
        </Button>
      </div>
      {aiEnabled ? null : (
        <p className="text-sm text-muted-foreground">
          AI drafts aren't set up yet, so you'll write the caption yourself on the next screen.
        </p>
      )}
    </form>
  );
}
