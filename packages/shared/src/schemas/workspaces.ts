import { z } from 'zod';
import { RoleSchema } from '../roles.js';

export const CreateWorkspaceBody = z.object({
  name: z.string().trim().min(1).max(80),
});
export type CreateWorkspaceBody = z.infer<typeof CreateWorkspaceBody>;

export const MemberRoleBody = z.object({
  role: RoleSchema,
});
export type MemberRoleBody = z.infer<typeof MemberRoleBody>;
