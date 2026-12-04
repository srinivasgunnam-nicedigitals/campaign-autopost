/** Every platform and upload limit in one place, so a Meta change is a one-line edit. */
export const LIMITS = {
  hashtags: 5,
  instagramCaption: 2200,
  facebookCaption: 5000,
  hook: 125,
  altText: 1000,
  carouselImages: 10,
  imageBytes: 15 * 1024 * 1024,
  /** Below Cloudflare's 100 MB request limit (production is behind its proxy), with room for the form's own bytes. */
  videoBytes: 95 * 1024 * 1024,
  /** Instagram feed images: width / height must be within this range. */
  instagramMinRatio: 0.8,
  instagramMaxRatio: 1.91,
} as const;

export const PUBLISH = {
  /** Waits before attempts 2, 3 and 4. After the last one the team is alerted. */
  retryMinutes: [1, 5, 15],
  lateAlertMinutes: 15,
  /** A target still 'publishing' after this long was interrupted. */
  staleClaimMinutes: 30,
} as const;

/** Reading a published post's numbers back from Meta. */
export const METRICS = {
  /** How often the worker looks for posts whose numbers are due. */
  checkEveryMinutes: 10,
  /** How old a post's numbers may get before they are read again. */
  refreshEveryHours: 3,
  /** After this many days a post's numbers stop changing much, so they are left as they are. */
  forDays: 30,
  /** Platforms read per check, so a big backlog never floods Meta. */
  perCheck: 40,
  /**
   * Meta's names for the insights read. Meta renames these from time to time: if it refuses
   * them, likes, comments and shares are still read and reach shows as not available.
   */
  facebookInsights: ['post_impressions_unique', 'post_clicks'],
  instagramInsights: ['reach', 'saved', 'shares'],
} as const;

export const RISKY_CLAIMS = [
  'guaranteed',
  'guarantee',
  '100% safe',
  'risk-free',
  'risk free',
  'miracle',
  'cure',
  'no side effects',
  'best in the world',
  'number one',
  '#1',
] as const;

/** How many of the brand's recent posts a draft sees, and how much of each. */
export const DRAFTS = { recentCaptions: 10, recentCaptionChars: 300 } as const;

/** Tags too broad to help anyone find a post; dropped when the AI suggests them, kept when the brand or campaign chose them. */
export const GENERIC_HASHTAGS = [
  'love',
  'instagood',
  'photooftheday',
  'instadaily',
  'follow',
  'followme',
  'followforfollow',
  'like4like',
  'likeforlikes',
  'viral',
  'trending',
  'explore',
  'explorepage',
  'fyp',
  'foryou',
  'reels',
  'reelsinstagram',
  'instagram',
  'picoftheday',
  'happy',
] as const;

/** Phrases Meta treats as engagement bait; a draft using one is retried once. */
export const ENGAGEMENT_BAIT = [
  'tag a friend',
  'tag your friends',
  'like and share',
  'like & share',
  'share this post',
  'comment yes',
  'comment below if',
  'double tap',
  'follow for more',
  'link in bio to win',
] as const;
