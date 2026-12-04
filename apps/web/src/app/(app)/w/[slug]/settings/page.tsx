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

  // Only what this person may see, in the order they are listed.
  const sections = [
    accounts && {
      id: 'accounts',
      label: 'Connected accounts',
      node: <AccountsSection slug={workspace.slug} accounts={accounts} isOwner={me.isOwner} />,
    },
    access.brandSettings && {
      id: 'brand',
      label: 'Brand',
      node: <BrandSection slug={workspace.slug} name={workspace.name} />,
    },
    profile && {
      id: 'voice',
      label: 'Brand voice',
      node: <BrandVoiceSection slug={workspace.slug} profile={profile} />,
    },
    campaigns && {
      id: 'campaigns',
      label: 'Campaigns',
      node: <CampaignsSection slug={workspace.slug} campaigns={campaigns} />,
    },
    {
      id: 'team',
      label: 'Team',
      node: (
        <TeamSection
          slug={workspace.slug}
          members={members}
          canManage={access.manageTeam}
          selfApproval={access.selfApproval ? { allowed: workspace.allowSelfApproval } : null}
        />
      ),
    },
  ].filter((s) => !!s);

  return (
    <>
      <PageHeader
        title={`Settings · ${workspace.name}`}
        subtitle={`Everything here applies to ${workspace.name} only.`}
      />
      {access.readOnly ? (
        <p className="rounded-xl border border-border bg-card px-6 py-4 text-sm text-muted-foreground">
          Only admins can change brand settings.
        </p>
      ) : null}
      {sections.length > 1 ? (
        <nav aria-label="Settings sections" className="flex flex-wrap gap-1.5">
          {sections.map((s) => (
            <a
              key={s.id}
              href={`#${s.id}`}
              className="flex min-h-11 items-center rounded-full border border-input px-4 text-sm text-foreground no-underline hover:bg-muted hover:text-foreground"
            >
              {s.label}
            </a>
          ))}
        </nav>
      ) : null}
      <div className="grid max-w-3xl grid-cols-1 items-start gap-5">
        {sections.map((s) => (
          <div key={s.id} id={s.id} className="min-w-0 scroll-mt-4">
            {s.node}
          </div>
        ))}
      </div>
    </>
  );
}
