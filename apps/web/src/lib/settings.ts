import { type Actor, can, type Role } from '@cap/shared';

export type Platform = 'facebook' | 'instagram' | 'whatsapp';

/**
 * What the Settings screen shows this person. It only hides what the API would refuse: the API
 * is the authority and checks every one of these again.
 */
export function settingsAccess(actor: Actor) {
  const brandSettings = can(actor, 'brand.settings');
  const manageTeam = can(actor, 'team.manage');
  return {
    brandSettings,
    manageTeam,
    selfApproval: can(actor, 'workspace.selfApproval'),
    readOnly: !brandSettings && !manageTeam,
  };
}

// The team works from India; one fixed zone also keeps the server and browser renders identical.
const LONG_DATE = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'Asia/Kolkata' });

/** "1 December 2026". */
export function formatLongDate(iso: string): string {
  return LONG_DATE.format(new Date(iso));
}

export const PLATFORM_NAME: Record<Platform, string> = {
  facebook: 'Facebook Page',
  instagram: 'Instagram',
  whatsapp: 'WhatsApp number',
};

const GROUPS: { platform: Platform; label: string }[] = [
  { platform: 'facebook', label: 'Facebook Pages' },
  { platform: 'instagram', label: 'Instagram accounts' },
  { platform: 'whatsapp', label: 'WhatsApp numbers' },
];

/** Accounts grouped by platform, in a fixed order, leaving out platforms with none. */
export function groupByPlatform<T extends { platform: string }>(
  items: T[],
): { platform: Platform; label: string; items: T[] }[] {
  return GROUPS.map((g) => ({
    ...g,
    items: items.filter((i) => i.platform === g.platform),
  })).filter((g) => g.items.length > 0);
}

/**
 * The accounts a brand holds now. Saving replaces the brand's whole set, so these start ticked:
 * leaving one unticked by accident would disconnect it.
 */
export function assignedTo(
  assets: { externalId: string; assignedWorkspace: { slug: string } | null }[],
  slug: string,
): Set<string> {
  return new Set(assets.filter((a) => a.assignedWorkspace?.slug === slug).map((a) => a.externalId));
}

export const ROLE_LABEL: Record<Role, string> = {
  admin: 'Admin',
  approver: 'Approver',
  creator: 'Creator',
};

/** "Bakery", "Bakery and Gym", "Bakery, Gym and Salon". */
export function listNames(names: string[]): string {
  const last = names.at(-1) ?? '';
  return names.length < 2 ? last : `${names.slice(0, -1).join(', ')} and ${last}`;
}

/** After an invite: the email is queued separately, and a queue outage does not undo the invite. */
export function inviteSentMessage(email: string, emailQueued: boolean): string {
  return emailQueued
    ? `Invite sent to ${email}.`
    : `We saved the invite for ${email}, but the email didn't go out. Try again in a few minutes.`;
}

// Shapes of the API responses the Settings and Owner screens read.
export interface WorkspaceDetail {
  id: string;
  name: string;
  slug: string;
  allowSelfApproval: boolean;
  role: Role | null;
}
export interface Member {
  userId: string;
  email: string;
  name: string | null;
  role: Role;
}
export interface BrandAccount {
  platform: Platform;
  externalId: string;
  displayName: string;
}
export interface DiscoveredAsset extends BrandAccount {
  assignedWorkspace: { slug: string; name: string } | null;
}
export type ConnectionStatus =
  | { connected: false }
  | { connected: true; label: string; connectedAt: string };
