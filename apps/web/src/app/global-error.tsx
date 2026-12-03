'use client';

// Only for a failure in the root layout itself, which replaces the whole document: no app styles
// or fonts can be assumed here, so it is plain HTML with inline styles.
export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body
        style={{
          fontFamily: 'system-ui, sans-serif',
          padding: '48px 16px',
          color: '#EDEDF0',
          background: '#0B0B0F',
          colorScheme: 'dark',
        }}
      >
        <main role="alert" style={{ maxWidth: 384, margin: '0 auto' }}>
          <h1 style={{ fontSize: 20 }}>Something went wrong</h1>
          <p style={{ color: '#A1A1AA' }}>
            We couldn't load this page. Please try again in a moment.
          </p>
          <button type="button" onClick={reset} style={{ minHeight: 44, padding: '0 16px' }}>
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
