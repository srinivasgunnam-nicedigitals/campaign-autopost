'use client';

import { LoadError } from '@/components/LoadError';

// Failures in the signed-in pages and the brand layout.
export default function AppError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return <LoadError reset={reset} />;
}
