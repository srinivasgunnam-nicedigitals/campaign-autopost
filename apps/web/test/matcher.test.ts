import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import nextConfig from '../next.config';
import { config } from '../src/middleware';

// Compile the matcher exactly as `next build` does, so the test covers the real regex Next runs
// (it wraps the source with optional /_next/data and .rsc parts) rather than a hand-made copy.
const require = createRequire(import.meta.url);
const { getMiddlewareMatchers } = require('next/dist/build/analysis/get-page-static-info.js') as {
  getMiddlewareMatchers: (m: string[], c: object) => { regexp: string }[];
};
const regexps = getMiddlewareMatchers(config.matcher, {}).map((m) => new RegExp(m.regexp));
const runs = (path: string) => regexps.some((r) => r.test(path));

describe('middleware matcher', () => {
  it.each([
    '/',
    '/w/brand-a/home',
    '/loginx',
    '/login-anything',
    '/login/extra',
    '/w/acme.co',
    '/w/acme.co/home',
    '/w/logopng',
    '/invitex',
  ])('runs on %s', (path) => {
    expect(runs(path)).toBe(true);
  });

  it.each([
    '/login',
    '/invite/abc123',
    '/api/me',
    '/api/auth/login',
    '/_next/static/chunks/main.js',
    '/_next/image',
    '/favicon.ico',
    '/robots.txt',
    '/logo.png',
    '/fonts/inter.woff2',
  ])('skips %s', (path) => {
    expect(runs(path)).toBe(false);
  });
});

describe('next.config headers', () => {
  it('sends no Referer from the invite and login pages, which can carry the invite token', async () => {
    const rules = (await nextConfig.headers?.()) ?? [];
    for (const source of ['/invite/:path*', '/login']) {
      const rule = rules.find((r) => r.source === source);
      expect(rule?.headers).toContainEqual({ key: 'Referrer-Policy', value: 'no-referrer' });
    }
  });
});
