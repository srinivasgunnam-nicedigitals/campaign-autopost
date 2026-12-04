'use client';

import {
  applyGuardrails,
  type BrandProfileBody,
  type Campaign,
  can,
  formatDateTime,
  fromLocalInput,
  LIMITS,
  type PostDetail,
  type Role,
  toLocalInput,
} from '@cap/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { FormError } from '@/components/auth/FormError';
import { PageHeader } from '@/components/PageHeader';
import { Field } from '@/components/posts/Field';
import { StatusLine } from '@/components/SettingsCard';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { ApiError, api } from '@/lib/api';
import { workspacePath } from '@/lib/nav';
import { PLATFORM_LABEL, postKind, postTitle, STATUS_LABEL, toHashtags } from '@/lib/posts';
import { useHydrated } from '@/lib/use-hydrated';
import { Preview } from './Preview';
import { Results } from './Results';
import { Steps } from './Steps';

const fieldsOf = (p: PostDetail) => ({
  instagramCaption: p.instagramCaption,
  facebookCaption: p.facebookCaption,
  hashtags: p.hashtags.join(' '),
  altText: p.altText,
});
type Fields = ReturnType<typeof fieldsOf>;

// What an approver has to have seen: the words and the pictures.
const contentOf = (p: PostDetail, f: Fields) =>
  JSON.stringify([
    f.instagramCaption.trim(),
    f.facebookCaption.trim(),
    toHashtags(f.hashtags),
    f.altText.trim(),
    p.media.map((m) => m.id),
  ]);

const defaultTime = () => toLocalInput(new Date(Date.now() + 3_600_000));
const CHANGED = 'This post changed while you were looking. Check it again.';

export function PostEditor({
  slug,
  brandName,
  initial,
  campaign,
  profile,
  isOwner,
  role,
  review = false,
}: {
  slug: string;
  brandName: string;
  initial: PostDetail;
  campaign: Campaign | null;
  profile: BrandProfileBody;
  isOwner: boolean;
  role: Role | null;
  /** Shown beside the Review queue, which has its own heading. */
  review?: boolean;
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [post, setPost] = useState(initial);
  const [fields, setFields] = useState(() => fieldsOf(initial));
  const [time, setTime] = useState(() =>
    initial.scheduledAt ? toLocalInput(initial.scheduledAt) : '',
  );
  const [sendBack, setSendBack] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Set after hydration: "an hour from now" differs between server and browser.
  useEffect(() => setTime((t) => t || defaultTime()), []);

  const url = `/api/workspaces/${encodeURIComponent(slug)}/posts/${post.id}`;
  const show = useCallback((next: PostDetail) => {
    setPost(next);
    setFields(fieldsOf(next));
    if (next.scheduledAt) setTime(toLocalInput(next.scheduledAt));
  }, []);

  // While the AI writes, or a scheduled post waits for the worker, look again now and then.
  const writing = post.aiStatus === 'pending';
  const going = post.status === 'approved';
  useEffect(() => {
    if (!writing && !going) return;
    const timer = setInterval(
      () => {
        api<PostDetail>(url)
          .then((next) => {
            if (writing) {
              if (next.aiStatus !== 'pending') show(next);
            } else if (next.updatedAt !== post.updatedAt) show(next);
            // Only platform progress moved: keep whatever is being typed.
            else setPost(next);
          })
          .catch(() => {});
      },
      writing ? 3000 : 15_000,
    );
    return () => clearInterval(timer);
  }, [writing, going, url, post.updatedAt, show]);

  const actor = { isOwner, role };
  const published = post.status === 'published';
  const live =
    published || post.targets.some((t) => ['publishing', 'published'].includes(t.status));
  // Typing before hydration would show text that React never receives.
  const locked = !hydrated || live || writing || !can(actor, 'post.create');
  const dirty = JSON.stringify(fields) !== JSON.stringify(fieldsOf(post));
  const set = (key: keyof Fields) => (value: string) => setFields((f) => ({ ...f, [key]: value }));

  const checks = applyGuardrails(
    { ...fields, hashtags: toHashtags(fields.hashtags) },
    {
      brandHashtags: profile.brandHashtags,
      campaignHashtags: campaign?.hashtags ?? [],
      bannedWords: profile.bannedWords,
      offer: campaign?.offer ?? '',
    },
  );
  const issues = [...new Set([...(post.ai?.issues ?? []), ...checks.issues])];
  const sentHashtags = checks.hashtags.join(' ');
  const typedHashtags = fields.hashtags.trim().replace(/\s+/g, ' ');

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await action();
      // Keep the Review queue in step without swapping this post out from under the person.
      if (review) {
        router.replace(`${workspacePath(slug, 'review')}?post=${post.id}`, { scroll: false });
        router.refresh();
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
      // The post may have changed underneath us. If someone else changed it, show their version,
      // so the next click cannot put the old words back over it.
      const changed = err instanceof ApiError && err.code === 'post_changed';
      await api<PostDetail>(url)
        .then(changed ? show : setPost)
        .catch(() => {});
    } finally {
      setBusy(false);
    }
  }

  const send = (path: string, method: string, body?: object) =>
    api<PostDetail>(`${url}${path}`, { method, body: body ? JSON.stringify(body) : undefined });

  async function saveIfDirty(): Promise<PostDetail> {
    if (!dirty) return post;
    const next = await send('', 'PATCH', { ...fields, hashtags: checks.hashtags });
    show(next);
    return next;
  }

  const scheduledAt = () => {
    const iso = fromLocalInput(time);
    if (!iso) throw new ApiError(400, 'bad_time', 'Pick a post time.');
    return iso;
  };

  const save = () =>
    run(async () => {
      const wasApproved = post.status === 'approved';
      await saveIfDirty();
      setNotice(wasApproved ? 'Saved. It needs approval again.' : 'Saved.');
    });

  const submit = () =>
    run(async () => {
      await saveIfDirty();
      show(await send('/submit', 'POST'));
      setNotice('Sent for approval.');
    });

  const approve = () =>
    run(async () => {
      const at = scheduledAt();
      // What is on screen now, as it should read once saved.
      const seen = contentOf(
        post,
        dirty ? { ...fields, hashtags: checks.hashtags.join(' ') } : fields,
      );
      let current = await saveIfDirty();
      if (current.status === 'draft') current = await send('/submit', 'POST');
      // If someone else changed it meanwhile, show it again before approving.
      if (contentOf(current, fieldsOf(current)) !== seen) {
        show(current);
        throw new ApiError(409, 'post_changed', CHANGED);
      }
      show(await send('/approve', 'POST', { scheduledAt: at, seenAt: current.updatedAt }));
      setNotice('Approved and scheduled.');
    });

  const upload = (files: File[]) =>
    run(async () => {
      await saveIfDirty();
      for (const file of files) {
        const data = new FormData();
        data.append('file', file);
        show(await api<PostDetail>(`${url}/media`, { method: 'POST', body: data }));
      }
    });

  const disabled = busy || !hydrated;
  const canApprove = post.canApprove && (post.status === 'draft' || post.status === 'in_review');
  const where = post.platforms.map((p) => PLATFORM_LABEL[p]).join(' and ');

  return (
    <>
      {review ? null : (
        <Link
          href={workspacePath(slug, 'posts')}
          className="-mb-3 flex min-h-11 w-fit items-center text-sm"
        >
          ← All posts
        </Link>
      )}
      <PageHeader
        as={review ? 'h2' : 'h1'}
        title={
          review && canApprove && post.status === 'in_review'
            ? `Approve ${postTitle(post)}?`
            : `${postTitle(post)} · ${postKind(post)}`
        }
        subtitle={`From ${post.authorName} · ${where} · ${STATUS_LABEL[post.status]}${
          post.platforms.length > 1 ? ' · one approval covers both' : ''
        }`}
      />
      <Steps status={post.status} />
      <Results targets={post.targets} />
      {post.sendBackNote && post.status === 'draft' ? (
        <p className="rounded-xl bg-warn px-4 py-3.5 text-sm text-warn-foreground">
          <strong>Sent back:</strong> {post.sendBackNote}
        </p>
      ) : null}
      {writing ? (
        <p role="status" className="rounded-xl border border-border bg-card px-4 py-3.5 text-sm">
          The AI is writing a draft. This page updates by itself.
        </p>
      ) : null}
      {post.aiError ? <FormError>{post.aiError}</FormError> : null}
      {post.targets
        .filter((t) => t.error)
        .map((t) => (
          <FormError key={t.platform}>
            <strong>{PLATFORM_LABEL[t.platform]}:</strong> {t.error}
          </FormError>
        ))}
      {issues.length > 0 && !published ? (
        <div
          role="alert"
          className="flex flex-col gap-1 rounded-xl bg-warn px-4 py-3.5 text-sm text-warn-foreground"
        >
          <strong>Please check:</strong>
          <ul className="list-disc pl-5">
            {issues.map((i) => (
              <li key={i}>{i}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {error ? <FormError>{error}</FormError> : null}
      <StatusLine>{notice}</StatusLine>

      <div className="@container/editor flex flex-wrap items-start gap-6">
        <Preview
          platforms={post.platforms}
          brandName={brandName}
          media={post.media}
          captions={{ instagram: fields.instagramCaption, facebook: fields.facebookCaption }}
          hashtags={checks.hashtags}
          link={campaign?.link ?? ''}
          campaignName={campaign?.name ?? ''}
          altText={fields.altText}
        />
        <Card className="min-w-0 flex-[1_1_380px] gap-4">
          {post.ai?.summary ? (
            <p className="text-[13px] text-muted-foreground">What the AI saw: {post.ai.summary}</p>
          ) : null}
          {post.platforms.includes('instagram') ? (
            <Field
              label="Instagram caption"
              hint={`${fields.instagramCaption.length} of ${LIMITS.instagramCaption} characters`}
            >
              {(id) => (
                <Textarea
                  id={id}
                  rows={6}
                  maxLength={LIMITS.instagramCaption}
                  disabled={locked}
                  value={fields.instagramCaption}
                  onChange={(e) => set('instagramCaption')(e.target.value)}
                />
              )}
            </Field>
          ) : null}
          {post.ai && post.ai.alternatives.length > 0 && !locked ? (
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2 text-sm font-medium">
                Other versions of the Instagram caption
              </legend>
              {post.ai.alternatives.map((text) => (
                <button
                  key={text}
                  type="button"
                  disabled={disabled}
                  aria-pressed={fields.instagramCaption === text}
                  onClick={() => set('instagramCaption')(text)}
                  className="min-h-11 cursor-pointer whitespace-pre-wrap rounded-xl border border-border px-3.5 py-3 text-left text-sm hover:bg-muted aria-pressed:border-primary aria-pressed:bg-info"
                >
                  {text}
                  <span className="mt-1 block font-semibold text-link">
                    {fields.instagramCaption === text ? 'Using this one' : 'Use this one'}
                  </span>
                </button>
              ))}
            </fieldset>
          ) : null}
          {post.platforms.includes('facebook') ? (
            <Field
              label="Facebook caption"
              hint={`${fields.facebookCaption.length} of ${LIMITS.facebookCaption} characters`}
            >
              {(id) => (
                <Textarea
                  id={id}
                  rows={5}
                  maxLength={LIMITS.facebookCaption}
                  disabled={locked}
                  value={fields.facebookCaption}
                  onChange={(e) => set('facebookCaption')(e.target.value)}
                />
              )}
            </Field>
          ) : null}
          {post.platforms.includes('instagram') ? (
            <>
              <Field
                label={`Hashtags (Instagram allows ${LIMITS.hashtags})`}
                hint={
                  sentHashtags !== typedHashtags ? `Will be sent: ${sentHashtags || 'none'}` : null
                }
              >
                {(id) => (
                  <Input
                    id={id}
                    disabled={locked}
                    value={fields.hashtags}
                    onChange={(e) => set('hashtags')(e.target.value)}
                  />
                )}
              </Field>
              <Field
                label="Photo description (for screen readers)"
                hint={`${fields.altText.length} of ${LIMITS.altText} characters`}
              >
                {(id) => (
                  <Textarea
                    id={id}
                    rows={3}
                    disabled={locked}
                    maxLength={LIMITS.altText}
                    value={fields.altText}
                    onChange={(e) => set('altText')(e.target.value)}
                  />
                )}
              </Field>
            </>
          ) : null}

          {live ? null : (
            <div className="flex flex-col gap-2">
              <p className="text-sm font-medium">Photos or video</p>
              <ul className="flex flex-col gap-1">
                {post.media.map((m, i) => (
                  <li key={m.id} className="flex items-center gap-2 text-sm">
                    {m.kind === 'video' ? (
                      <span
                        aria-hidden="true"
                        className="grid size-12 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground"
                      >
                        <svg
                          aria-hidden="true"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          className="size-5"
                        >
                          <rect x="2" y="5" width="14" height="14" rx="2" />
                          <path d="m16 10 6-4v12l-6-4" />
                        </svg>
                      </span>
                    ) : (
                      // biome-ignore lint/performance/noImgElement: a short-lived signed link, not a site asset
                      <img
                        src={m.url}
                        alt=""
                        className="size-12 shrink-0 rounded-md object-cover"
                      />
                    )}
                    <span className="flex-1">
                      {m.kind === 'video' ? 'Video' : `Photo ${i + 1}`}
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={disabled || locked}
                      onClick={() => run(async () => show(await send(`/media/${m.id}`, 'DELETE')))}
                    >
                      Remove
                    </Button>
                  </li>
                ))}
              </ul>
              <label className="inline-flex min-h-11 cursor-pointer items-center self-start rounded-md border border-border px-4 font-semibold text-sm focus-within:ring-2 focus-within:ring-ring hover:bg-muted">
                Add a file
                <input
                  type="file"
                  multiple
                  className="sr-only"
                  disabled={disabled || locked}
                  accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime"
                  onChange={(e) => {
                    const files = [...(e.target.files ?? [])];
                    e.target.value = '';
                    if (files.length > 0) void upload(files);
                  }}
                />
              </label>
            </div>
          )}

          {published && post.scheduledAt ? (
            <p className="text-sm">Posted. It was due {formatDateTime(post.scheduledAt)}.</p>
          ) : null}
          {!live && (canApprove || (going && can(actor, 'post.schedule'))) ? (
            <Field label="Post time (India time)">
              {(id) => (
                <Input
                  id={id}
                  type="datetime-local"
                  disabled={!hydrated}
                  value={time}
                  onChange={(e) => setTime(e.target.value)}
                />
              )}
            </Field>
          ) : null}
          {going && !live ? (
            <p className="text-[13px] text-muted-foreground">
              Changing anything after approval sends the post back for approval.
            </p>
          ) : null}

          {sendBack !== null ? (
            <Field label="What should change?">
              {(id) => (
                <Textarea
                  id={id}
                  rows={3}
                  maxLength={500}
                  value={sendBack}
                  onChange={(e) => setSendBack(e.target.value)}
                />
              )}
            </Field>
          ) : null}

          <div className="flex flex-wrap items-center justify-end gap-3">
            {!live && can(actor, 'post.create') ? (
              <Button
                type="button"
                variant="ghost"
                className="mr-auto text-destructive"
                disabled={disabled}
                onClick={() => {
                  if (!window.confirm('Delete this post?')) return;
                  void run(async () => {
                    await send('', 'DELETE');
                    router.push(workspacePath(slug, review ? 'review' : 'posts'));
                  });
                }}
              >
                Delete post
              </Button>
            ) : null}
            {post.aiEnabled && !live && post.media.length > 0 ? (
              <Button
                type="button"
                variant="outline"
                disabled={disabled || writing}
                onClick={() => run(async () => show(await send('/draft', 'POST')))}
              >
                {post.ai ? 'Draft again' : 'Write with AI'}
              </Button>
            ) : null}
            {post.status === 'in_review' && can(actor, 'post.approve') ? (
              <Button
                type="button"
                variant="outline"
                disabled={disabled || (sendBack !== null && !sendBack.trim())}
                onClick={() => {
                  if (sendBack === null) return setSendBack('');
                  void run(async () => {
                    show(await send('/send-back', 'POST', { note: sendBack.trim() }));
                    setSendBack(null);
                  });
                }}
              >
                Send back to creator
              </Button>
            ) : null}
            {going && !live && can(actor, 'post.schedule') ? (
              <>
                <Button
                  type="button"
                  variant="outline"
                  disabled={disabled}
                  onClick={() => run(async () => show(await send('/unschedule', 'POST')))}
                >
                  Take off the schedule
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={disabled || dirty}
                  onClick={() =>
                    run(async () => {
                      show(await send('/schedule', 'PUT', { scheduledAt: scheduledAt() }));
                      setNotice('New time saved.');
                    })
                  }
                >
                  Change time
                </Button>
              </>
            ) : null}
            {dirty && !locked && (canApprove || post.status !== 'draft') ? (
              <Button
                type="button"
                variant={canApprove ? 'outline' : 'default'}
                size="lg"
                disabled={disabled}
                onClick={save}
              >
                Save changes
              </Button>
            ) : null}
            {canApprove ? (
              <Button type="button" size="lg" disabled={disabled || writing} onClick={approve}>
                Approve and schedule
              </Button>
            ) : post.status === 'draft' && can(actor, 'post.create') ? (
              <Button type="button" size="lg" disabled={disabled || writing} onClick={submit}>
                Send for approval
              </Button>
            ) : null}
            {post.status === 'failed' && can(actor, 'post.schedule') ? (
              <Button
                type="button"
                size="lg"
                disabled={disabled}
                onClick={() => {
                  if (!window.confirm('Check the account first. Try again now?')) return;
                  void run(async () => show(await send('/retry', 'POST')));
                }}
              >
                Try again
              </Button>
            ) : null}
          </div>
        </Card>
      </div>
    </>
  );
}
