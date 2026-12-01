import { SignedIn } from '@/components/auth/SignedIn';

// Placeholder home until the dashboard shell (Task 12) replaces it.
export default function HomePage() {
  return (
    <main className="flex min-h-dvh items-start justify-center px-4 py-12">
      <div className="w-full max-w-sm">
        <SignedIn />
      </div>
    </main>
  );
}
