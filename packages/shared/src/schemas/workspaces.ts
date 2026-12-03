import { z } from 'zod';

export const CreateWorkspaceBody = z.object({
  name: z.string().trim().min(1).max(80),
});
export type CreateWorkspaceBody = z.infer<typeof CreateWorkspaceBody>;
