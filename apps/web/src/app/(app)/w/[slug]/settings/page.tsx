import type { Metadata } from 'next';
import { PageHeader } from '@/components/PageHeader';
import { getMe, getWorkspace, serverApi } from '@/lib/server-api';
import {
  type BrandAccount,
  type Member,
  settingsAccess,
  type WorkspaceDetail,
} from '@/lib/settings';
import { AccountsSection } from './AccountsSection';
import { BrandSection } from './BrandSection';
import { TeamSection } from './TeamSection';

export const metadata: Metadata = { title: 'Settings · Campaign Autopost' };

// docs/mockups/Settings.dc.html, the Connected accounts and Team cards. Brand voice, contacts and
// templates arrive in later phases. What each person sees follows `can()`, as the API does; the
// API still checks every request, so hiding a control is a courtesy, not the guard.
export default async function SettingsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const [me, summary] = await Promise.all([getMe(), getWorkspace(slug)]);
  const base = `/api/workspaces/${encodeURIComponent(summary.slug)}` as const;
  const workspace = await serverApi<WorkspaceDetail>(base);
  const access = settingsAccess({ isOwner: me.isOwner, role: workspace.role });
  const [members, accounts] = await Promise.all([
    serverApi<Member[]>(`${base}/members`),
    access.brandSettings ? serverApi<BrandAccount[]>(`${base}/accounts`) : null,
  ]);

  return (
    <>
      <PageHeader
        title={`Settings · ${workspace.name}`}
        subtitle={`Everything here applies to ${workspace.name} only.`}
      />
      {access.readOnly ? (
        <p className="rounded-xl border border-border bg-card px-6 py-4 text-sm text-muted-foreground">
          Only admins can change these settings.
        </p>
      ) : null}
      {accounts ? <AccountsSection slug={workspace.slug} accounts={accounts} /> : null}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,300px),1fr))] items-start gap-5">
        {access.brandSettings ? <BrandSection slug={workspace.slug} name={workspace.name} /> : null}
        <TeamSection
          slug={workspace.slug}
          members={members}
          canManage={access.manageTeam}
          selfApproval={access.selfApproval ? { allowed: workspace.allowSelfApproval } : null}
        />
      </div>
    </>
  );
}
