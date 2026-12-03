import { z } from 'zod';
import { type Role, RoleSchema } from '../roles.js';
import { Email } from './invites.js';

export const BrandAccess = z.object({ workspaceId: z.uuid(), role: RoleSchema });
export type BrandAccess = z.infer<typeof BrandAccess>;

const Brands = z
  .array(BrandAccess)
  .max(200)
  .refine((list) => new Set(list.map((b) => b.workspaceId)).size === list.length, {
    message: 'Each brand can be chosen only once.',
  });

export const InvitePersonBody = z.object({
  email: Email,
  brands: Brands.refine((list) => list.length > 0, { message: 'Choose at least one brand.' }),
});
export type InvitePersonBody = z.infer<typeof InvitePersonBody>;

/** A person's whole set of brands; empty takes all access away. */
export const AccessBody = z.object({ brands: Brands });
export type AccessBody = z.infer<typeof AccessBody>;

export interface PersonBrand {
  workspaceId: string;
  name: string;
  slug: string;
  role: Role;
}
export interface Person {
  userId: string;
  email: string;
  name: string | null;
  isOwner: boolean;
  brands: PersonBrand[];
}
export interface PendingInvite {
  id: string;
  email: string;
  brands: PersonBrand[];
  expiresAt: string;
}
export interface PeopleList {
  people: Person[];
  invites: PendingInvite[];
  /** The brands that can be given out (archived ones are not). */
  brands: { workspaceId: string; name: string; slug: string }[];
}
