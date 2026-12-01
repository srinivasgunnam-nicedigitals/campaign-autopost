'use client';

import { useEffect, useState } from 'react';

/**
 * False in the server render and until React has hydrated. Controls that only work through
 * React (a Select, a switch, a fetch on click) stay disabled until then, so an early click is
 * never silently lost.
 */
export function useHydrated(): boolean {
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);
  return hydrated;
}
