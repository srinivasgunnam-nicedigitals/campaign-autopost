import { z } from 'zod';
import { RoleSchema } from '../roles.js';

// Trim before validating, so a pasted address with a stray space still parses.
// Lower-casing keeps the stored and compared address canonical.
const Email = z.string().trim().toLowerCase().pipe(z.email());

export const LoginBody = z.object({
  email: Email,
  password: z.string().min(1).max(256, 'That password is too long (256 characters at most).'),
});
export type LoginBody = z.infer<typeof LoginBody>;

export const WorkspaceSummary = z.object({
  id: z.uuid(),
  name: z.string(),
  slug: z.string(),
  role: RoleSchema.nullable(),
});
export type WorkspaceSummary = z.infer<typeof WorkspaceSummary>;

export const Me = z.object({
  id: z.uuid(),
  email: z.string(),
  name: z.string().nullable(),
  isOwner: z.boolean(),
  workspaces: z.array(WorkspaceSummary),
});
export type Me = z.infer<typeof Me>;
