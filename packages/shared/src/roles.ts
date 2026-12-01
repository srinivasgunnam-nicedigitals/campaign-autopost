import { z } from 'zod';

// Per-workspace roles. The Owner is not a role: it sits above every brand and is
// carried as a separate flag, so `can` checks it first.
export const ROLES = ['creator', 'approver', 'admin'] as const;
export const RoleSchema = z.enum(ROLES);
export type Role = z.infer<typeof RoleSchema>;

export const ACTIONS = [
  'post.create',
  'post.approve',
  'post.schedule',
  'brand.settings',
  'team.manage',
  'accounts.connect',
  'workspace.create',
  'workspace.selfApproval',
] as const;
export type Action = (typeof ACTIONS)[number];

// Owner-only actions (accounts.connect, workspace.create, workspace.selfApproval)
// appear in no row, so only the Owner short-circuit in `can` grants them.
const ROLE_ACTIONS: Record<Role, readonly Action[]> = {
  creator: ['post.create'],
  approver: ['post.create', 'post.approve', 'post.schedule'],
  admin: ['post.create', 'post.approve', 'post.schedule', 'brand.settings', 'team.manage'],
};

export interface Actor {
  isOwner: boolean;
  role: Role | null;
}

export function can(actor: Actor, action: Action): boolean {
  if (actor.isOwner) return true;
  if (actor.role === null) return false;
  return ROLE_ACTIONS[actor.role].includes(action);
}
