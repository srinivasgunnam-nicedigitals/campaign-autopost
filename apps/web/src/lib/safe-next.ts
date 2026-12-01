/**
 * Returns `next` only when it is a path on this site, else null. Guards the post-login redirect
 * against open redirects: `//evil.com` and `/\evil.com` are protocol-relative to browsers, and
 * control characters or encoded slashes/backslashes can be normalised into the same thing.
 */
export function safeNext(next: string | string[] | null | undefined): string | null {
  if (typeof next !== 'string') return null;
  if (!next.startsWith('/') || next.startsWith('//')) return null;
  if (next.includes('\\')) return null;
  // biome-ignore lint/suspicious/noControlCharactersInRegex: rejecting control characters is the point.
  if (/[\u0000-\u001f\u007f\s]/.test(next)) return null;
  if (/%(2f|5c)/i.test(next)) return null;
  return next;
}
