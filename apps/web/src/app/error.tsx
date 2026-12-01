'use client';

import { LoadError } from '@/components/LoadError';

// An error boundary wraps a segment's children, not its own layout: (app)/error.tsx cannot catch a
// failure in (app)/layout.tsx (its getMe is the first API call on every signed-in page). This one,
// inside the root layout, does.
export default function RootError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return <LoadError reset={reset} />;
}
