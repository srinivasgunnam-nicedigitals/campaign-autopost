import type { Metadata } from 'next';
import { Inter, Space_Grotesk } from 'next/font/google';
import type { ReactNode } from 'react';
import './globals.css';

// next/font downloads Inter at build time and serves it from this origin: no runtime request
// to Google, so nothing (an invite token in a Referer, say) can leak there.
const inter = Inter({ subsets: ['latin'], variable: '--font-inter', display: 'swap' });

const heading = Space_Grotesk({
  subsets: ['latin'],
  variable: '--font-space-grotesk',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Campaign Autopost',
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${heading.variable}`}>
      <body className="min-h-dvh antialiased">{children}</body>
    </html>
  );
}
