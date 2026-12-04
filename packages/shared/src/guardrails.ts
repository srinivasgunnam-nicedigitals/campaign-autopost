import { ENGAGEMENT_BAIT, GENERIC_HASHTAGS, LIMITS, RISKY_CLAIMS } from './limits.js';
import type { PostPlatform } from './schemas/posts.js';

const tag = (raw: string) => {
  const word = raw.replace(/[^\p{L}\p{M}\p{N}_]/gu, '');
  return word ? `#${word}` : '';
};

const genericHashtags = new Set<string>(GENERIC_HASHTAGS);

/** Cleans tags and caps them at Instagram's limit, brand then campaign tags first. */
export function trimHashtags(
  tags: string[],
  brandTags: string[],
  campaignTags: string[],
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const suggested = tags.map(tag).filter((t) => !genericHashtags.has(t.slice(1).toLowerCase()));
  for (const t of [...brandTags.map(tag), ...campaignTags.map(tag), ...suggested]) {
    if (!t || seen.has(t.toLowerCase())) continue;
    seen.add(t.toLowerCase());
    out.push(t);
  }
  return out.slice(0, LIMITS.hashtags);
}

export interface CaptionDraft {
  instagramCaption: string;
  facebookCaption: string;
  hashtags: string[];
  alternatives?: string[];
}
export interface GuardrailRules {
  brandHashtags: string[];
  campaignHashtags: string[];
  bannedWords: string[];
  offer: string;
  recentHooks?: string[];
}

const escapeWord = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Whole words only: "cure" must not fire on "secure".
const mentions = (text: string, word: string) =>
  new RegExp(`(?<![\\p{L}\\p{N}])${escapeWord(word)}(?![\\p{L}\\p{N}])`, 'iu').test(text);

const percents = (text: string) => new Set(text.match(/\d+(?:\.\d+)?\s?%/g)?.map(compact) ?? []);
const compact = (s: string) => s.replace(/\s/g, '');

const webAddress = /https?:\/\/|\bwww\.[\p{L}\p{N}]/iu;

const normalizeHook = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/**
 * Checks run on every draft. `issues` are sentences for the reviewer; `fixable` are the ones
 * worth one automatic AI retry.
 */
export function applyGuardrails(draft: CaptionDraft, rules: GuardrailRules) {
  const hashtags = trimHashtags(draft.hashtags, rules.brandHashtags, rules.campaignHashtags);
  const issues: string[] = [];
  const fixable: string[] = [];
  const retry = (message: string) => {
    issues.push(message);
    fixable.push(message);
  };

  const hook = draft.instagramCaption.split('\n')[0] ?? '';
  if (hook.length > LIMITS.hook) {
    retry(`The first line is longer than ${LIMITS.hook} characters, so Instagram will cut it.`);
  }
  const normalizedHook = normalizeHook(hook);
  if (
    normalizedHook &&
    rules.recentHooks?.some((recent) => normalizeHook(recent) === normalizedHook)
  ) {
    retry('The first line is the same as a recent post. Try a new opening.');
  }
  const versionHooks = [
    normalizedHook,
    ...(draft.alternatives ?? []).map((caption) => normalizeHook(caption.split('\n')[0] ?? '')),
  ].filter(Boolean);
  if (new Set(versionHooks).size < versionHooks.length) {
    retry('Two of the caption versions start the same way. Each version should open differently.');
  }
  const withTags = draft.instagramCaption.length + hashtags.join(' ').length + 2;
  if (withTags > LIMITS.instagramCaption) {
    retry(`The Instagram caption is longer than ${LIMITS.instagramCaption} characters.`);
  }

  if (
    webAddress.test(draft.instagramCaption) ||
    draft.alternatives?.some((caption) => webAddress.test(caption))
  ) {
    retry(
      "The Instagram caption has a web address. Links can't be tapped on Instagram, so leave it out.",
    );
  }

  const all = `${draft.instagramCaption}\n${draft.facebookCaption}\n${hashtags.join(' ')}`;
  const bait = ENGAGEMENT_BAIT.find((phrase) => mentions(all, phrase));
  if (bait)
    retry(`The caption asks readers to "${bait}". Try a call to action that fits the post.`);
  for (const word of rules.bannedWords) {
    if (mentions(all, word)) issues.push(`The caption uses "${word}", which this brand avoids.`);
  }
  for (const claim of RISKY_CLAIMS) {
    if (mentions(all, claim)) {
      issues.push(`The caption says "${claim}". Check that we can back this claim up.`);
      break;
    }
  }
  const offered = percents(rules.offer);
  if (offered.size > 0) {
    for (const p of percents(all)) {
      if (!offered.has(p)) {
        issues.push(`The caption says ${p}, but the campaign offer is "${rules.offer}".`);
      }
    }
  }
  return { hashtags, issues, fixable };
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

/** Campaign link with UTM tags so clicks show up in the brand's own web analytics. */
export function addUtm(link: string, platform: PostPlatform, campaignName: string): string {
  const url = new URL(link);
  url.searchParams.set('utm_source', platform);
  url.searchParams.set('utm_medium', 'social');
  url.searchParams.set('utm_campaign', slug(campaignName) || 'campaign');
  return url.toString();
}

/** The exact text sent to a platform; the preview uses it too, so what you see is what goes out. */
export function composeCaption(input: {
  platform: PostPlatform;
  caption: string;
  hashtags: string[];
  link: string;
  campaignName: string;
}): string {
  let body = input.caption.trim();
  if (input.link) {
    const tagged = addUtm(input.link, input.platform, input.campaignName);
    if (body.includes(input.link)) body = body.replaceAll(input.link, tagged);
    // Instagram captions have no clickable links, so one is only added for Facebook.
    else if (input.platform === 'facebook') body = [body, tagged].filter(Boolean).join('\n\n');
  }
  return [body, input.hashtags.join(' ')].filter(Boolean).join('\n\n');
}
