'use client';

import { composeCaption, type PostMediaView, type PostPlatform } from '@cap/shared';
import { useState } from 'react';
import { PLATFORM_LABEL } from '@/lib/posts';
import { useHydrated } from '@/lib/use-hydrated';
import { cn } from '@/lib/utils';

/** The post roughly as a phone will show it, with the exact text that will be sent. */
export function Preview({
  platforms,
  brandName,
  media,
  captions,
  hashtags,
  link,
  campaignName,
  altText,
}: {
  platforms: PostPlatform[];
  brandName: string;
  media: PostMediaView[];
  captions: Record<PostPlatform, string>;
  hashtags: string[];
  link: string;
  campaignName: string;
  altText: string;
}) {
  const hydrated = useHydrated();
  const [tab, setTab] = useState<PostPlatform>(platforms[0] ?? 'instagram');
  const platform = platforms.includes(tab) ? tab : (platforms[0] ?? 'instagram');
  const [index, setIndex] = useState(0);
  const item = media[Math.min(index, media.length - 1)];
  const text = composeCaption({
    platform,
    caption: captions[platform],
    hashtags: platform === 'instagram' ? hashtags : [],
    link,
    campaignName,
  });
  return (
    <section
      aria-label="How it will look"
      className="flex min-w-0 flex-[0_1_340px] flex-col gap-3 @min-[744px]/editor:min-[1100px]:sticky @min-[744px]/editor:min-[1100px]:top-6 @min-[744px]/editor:min-[1100px]:self-start"
    >
      <h2 className="text-base font-semibold">How it will look</h2>
      <div className="flex gap-1 rounded-md bg-card p-1">
        {platforms.map((p) => (
          <button
            key={p}
            type="button"
            aria-pressed={p === platform}
            disabled={!hydrated}
            onClick={() => setTab(p)}
            className={cn(
              'min-h-11 flex-1 cursor-pointer rounded-[8px] text-sm',
              p === platform ? 'bg-muted font-semibold' : 'text-muted-foreground',
            )}
          >
            {PLATFORM_LABEL[p]}
          </button>
        ))}
      </div>
      <div className="w-full max-w-80 overflow-hidden rounded-[36px] border-8 border-border bg-black">
        <p className="px-3 py-2.5 text-[13px] font-semibold">{brandName}</p>
        {item?.kind === 'video' ? (
          // biome-ignore lint/a11y/useMediaCaption: the team's own upload, previewed before posting
          <video src={item.url} controls className="aspect-[9/12] w-full bg-muted object-contain" />
        ) : item ? (
          // biome-ignore lint/performance/noImgElement: a short-lived signed link, not a site asset
          <img src={item.url} alt={altText || 'Uploaded photo'} className="w-full bg-muted" />
        ) : (
          <p className="bg-muted px-3 py-16 text-center text-sm text-muted-foreground">
            No photo or video yet
          </p>
        )}
        {media.length > 1 ? (
          <div className="flex justify-center">
            {media.map((m, i) => (
              <button
                key={m.id}
                type="button"
                aria-label={`Show photo ${i + 1}`}
                disabled={!hydrated}
                onClick={() => setIndex(i)}
                className="flex size-11 cursor-pointer items-center justify-center"
              >
                <span
                  className={cn('size-2 rounded-full', i === index ? 'bg-primary' : 'bg-input')}
                />
              </button>
            ))}
          </div>
        ) : null}
        <p className="whitespace-pre-wrap break-words px-3 py-2.5 text-[13px] leading-snug">
          {text}
        </p>
      </div>
    </section>
  );
}
