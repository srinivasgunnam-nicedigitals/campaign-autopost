/** Every platform and upload limit in one place, so a Meta change is a one-line edit. */
export const LIMITS = {
  hashtags: 5,
  instagramCaption: 2200,
  facebookCaption: 5000,
  hook: 125,
  altText: 1000,
  carouselImages: 10,
  imageBytes: 15 * 1024 * 1024,
  videoBytes: 100 * 1024 * 1024,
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
