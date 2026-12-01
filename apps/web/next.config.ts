import type { NextConfig } from 'next';

// Where /api/* is proxied to. The browser only ever talks to this app's origin, so the API's
// httpOnly `sid` cookie is first-party and never readable from script.
const apiUrl = (process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:4000').replace(/\/+$/, '');

const config: NextConfig = {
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
      {
        // The invite token is in the path; never send it to another site in a Referer header.
        source: '/invite/:path*',
        headers: [{ key: 'Referrer-Policy', value: 'no-referrer' }],
      },
    ];
  },
};

export default config;
