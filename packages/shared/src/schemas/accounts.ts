import { z } from 'zod';

export const AccountCheckResult = z.array(
  z.object({
    platform: z.enum(['facebook', 'instagram', 'whatsapp']),
    ok: z.boolean(),
    message: z.string(),
  }),
);
export type AccountCheckResult = z.infer<typeof AccountCheckResult>;
