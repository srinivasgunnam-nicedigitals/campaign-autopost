import Link from 'next/link';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

// Also what a brand you are not in looks like, so a URL never confirms that a brand exists.
export default function NotFound() {
  return (
    <main className="flex min-h-dvh items-start justify-center px-4 py-12 sm:items-center">
      <div className="w-full max-w-sm">
        <Card>
          <CardHeader>
            <CardTitle>We couldn't find that page</CardTitle>
            <CardDescription>
              The link may be wrong, or the page may belong to a brand you're not part of.
            </CardDescription>
          </CardHeader>
          <Link
            href="/"
            className="inline-flex min-h-11 items-center self-start text-sm font-medium"
          >
            Go to your home page
          </Link>
        </Card>
      </div>
    </main>
  );
}
