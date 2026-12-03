import type { NextConfig } from 'next';

// Where /api/* is proxied to. The browser only ever talks to this app's origin, so the API's
// httpOnly `sid` cookie is first-party and never readable from script.
// Resolved at `next build`: rewrites are serialised into .next/routes-manifest.json, so the
// deploy must pass API_INTERNAL_URL as a build argument, not only as a runtime env var.
const apiUrl = (process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:4400').replace(/\/+$/, '');

const NO_REFERRER = { key: 'Referrer-Policy', value: 'no-referrer' };

const config: NextConfig = {
  // A second server (the e2e one) beside a running `pnpm dev` needs its own build folder:
  // two servers writing one .next folder serve each other's half-built files.
  distDir: process.env.NEXT_DIST_DIR || '.next',
  reactStrictMode: true,
  poweredByHeader: false,
  // Biome lints this repo; Next's built-in ESLint step has no config to run.
  eslint: { ignoreDuringBuilds: true },
  // `next dev` prints every request path, and an invite path carries its one-time token.
  logging: { incomingRequests: false },
  // @cap/shared is TypeScript source with NodeNext-style `.js` import specifiers.
  transpilePackages: ['@cap/shared'],
  webpack(webpackConfig) {
    webpackConfig.resolve.extensionAlias = {
      ...webpackConfig.resolve.extensionAlias,
      '.js': ['.ts', '.tsx', '.js'],
    };
    return webpackConfig;
  },
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${apiUrl}/api/:path*` }];
  },
  async headers() {
    return [
      // The invite token is in the path (and in /login?next=/invite/<token> after a 409);
      // never send it to another site in a Referer header.
      { source: '/invite/:path*', headers: [NO_REFERRER] },
      { source: '/login', headers: [NO_REFERRER] },
    ];
  },
};

export default config;
