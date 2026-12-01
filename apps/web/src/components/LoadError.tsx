'use client';

import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

/**
 * What a server-component failure looks like (an API outage, a 5xx). Next hides the real message
 * in production, so this never tries to show it.
 */
export function LoadError({ reset }: { reset: () => void }) {
  return (
    <main className="flex min-h-dvh items-start justify-center px-4 py-12 sm:items-center">
      <div className="w-full max-w-sm">
        <Card role="alert">
          <CardHeader>
            <CardTitle>Something went wrong</CardTitle>
            <CardDescription>
              We couldn't load this page. Please try again in a moment.
            </CardDescription>
          </CardHeader>
          <Button onClick={reset}>Try again</Button>
        </Card>
      </div>
    </main>
  );
}
