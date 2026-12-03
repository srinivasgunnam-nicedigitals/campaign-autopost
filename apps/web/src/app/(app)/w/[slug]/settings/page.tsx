import { type BrandProfileBody, type Campaign, can } from '@cap/shared';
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
import { BrandVoiceSection } from './BrandVoiceSection';
import { CampaignsSection } from './CampaignsSection';
import { TeamSection } from './TeamSection';

export const metadata: Metadata = { title: 'Settings · Campaign Autopost' };

// docs/mockups/Settings.dc.html. Contacts and templates arrive with WhatsApp. What each person sees follows `can()`, as the API does; the
// API still checks every request, so hiding a control is a courtesy, not the guard.
export default async function SettingsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const [me, summary] = await Promise.all([getMe(), getWorkspace(slug)]);
  const base = `/api/workspaces/${encodeURIComponent(summary.slug)}` as const;
  const workspace = await serverApi<WorkspaceDetail>(base);
  const access = settingsAccess({ isOwner: me.isOwner, role: workspace.role });
  const canPost = can({ isOwner: me.isOwner, role: workspace.role }, 'post.create');
  const [profile, campaigns] = await Promise.all([
    access.brandSettings ? serverApi<BrandProfileBody>(`${base}/brand-profile`) : null,
    canPost ? serverApi<Campaign[]>(`${base}/campaigns`) : null,
  ]);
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
          Only admins can change brand settings and the team.
        </p>
      ) : null}
      {accounts ? <AccountsSection slug={workspace.slug} accounts={accounts} /> : null}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,300px),1fr))] items-start gap-5">
        {access.brandSettings ? <BrandSection slug={workspace.slug} name={workspace.name} /> : null}
        {profile ? <BrandVoiceSection slug={workspace.slug} profile={profile} /> : null}
        {campaigns ? <CampaignsSection slug={workspace.slug} campaigns={campaigns} /> : null}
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
