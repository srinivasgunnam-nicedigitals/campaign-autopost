import { z } from 'zod';
import { RoleSchema } from '../roles.js';

const Email = z.string().trim().toLowerCase().pipe(z.email());

export const InviteBody = z.object({
  email: Email,
  role: RoleSchema,
});
export type InviteBody = z.infer<typeof InviteBody>;

export const AcceptInviteBody = z.object({
  name: z.string().trim().min(1).max(80),
  password: z.string().min(10).max(256, 'That password is too long (256 characters at most).'),
});
export type AcceptInviteBody = z.infer<typeof AcceptInviteBody>;
