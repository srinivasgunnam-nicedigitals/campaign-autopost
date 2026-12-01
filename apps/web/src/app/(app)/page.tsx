import { redirect } from 'next/navigation';
import { CreateBrandForm } from '@/components/CreateBrandForm';
import { LogoutButton } from '@/components/LogoutButton';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { workspacePath } from '@/lib/nav';
import { getMe } from '@/lib/server-api';

// `/` has no screen of its own: it opens the first brand, in the order /api/me lists them. Only
// someone with no brand yet stays here, to an empty state that says what happens next.
export default async function RootPage() {
  const me = await getMe();
  const first = me.workspaces[0];
  if (first) redirect(workspacePath(first.slug));

  return (
    <main className="flex min-h-dvh items-start justify-center px-4 py-12 sm:items-center">
      <div className="flex w-full max-w-sm flex-col gap-4">
        <Card>
          <CardHeader>
            {me.isOwner ? (
              <>
                <CardTitle>Create your first brand</CardTitle>
                <CardDescription>
                  Each brand gets its own posts, team and connected accounts.
                </CardDescription>
              </>
            ) : (
              <>
                <CardTitle>You haven't been added to a brand yet</CardTitle>
                <CardDescription>
                  Ask the Owner to invite you to a brand. You'll get an email when they do.
                </CardDescription>
              </>
            )}
          </CardHeader>
          {me.isOwner ? (
            <CardContent>
              <CreateBrandForm />
            </CardContent>
          ) : null}
        </Card>
        <p className="text-center text-sm text-muted-foreground">Signed in as {me.email}</p>
        <LogoutButton />
      </div>
    </main>
  );
}
