import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { createDb, type Db } from '@cap/db';
import { InviteBody } from '@cap/shared';
import { z } from 'zod';
import { recordAudit } from '../audit.js';
import { createInvite } from '../invites/service.js';

/**
 * Mints an Owner invite and returns its link. No email is sent: the first Owner is created
 * before mail may work, so the operator hands the link over directly. Re-running for the same
 * address replaces the earlier link.
 */
export async function createOwnerInvite(db: Db, email: string, appUrl: string): Promise<string> {
  const { token } = await createInvite(db, recordAudit, {
    actorId: null,
    workspace: null,
    role: null,
    email: email.trim().toLowerCase(),
    now: new Date(),
    auditExtra: { via: 'cli' },
  });
  return `${appUrl.replace(/\/+$/, '')}/invite/${token}`;
}

const USAGE = 'Usage: pnpm owner:create --email you@company.com';

// The command needs only these two, so it must not demand the rest of the API's configuration.
const CliEnv = z.object({ DATABASE_URL: z.string().min(1), APP_URL: z.string().url() });

async function main(): Promise<number> {
  const { values } = parseArgs({ options: { email: { type: 'string' } }, strict: false });
  const email = InviteBody.shape.email.safeParse(values.email);
  if (!email.success) {
    console.error(`Please give a valid email address.\n${USAGE}`);
    return 1;
  }
  const env = CliEnv.safeParse(process.env);
  if (!env.success) {
    const names = [...new Set(env.error.issues.map((i) => String(i.path[0])))].join(', ');
    console.error(`Missing or invalid setting: ${names}. Set it in .env and try again.`);
    return 1;
  }
  const db = createDb(env.data.DATABASE_URL);
  try {
    console.log(await createOwnerInvite(db, email.data, env.data.APP_URL));
    return 0;
  } catch (err) {
    console.error(err instanceof Error ? err.message : 'Could not create the invite.');
    return 1;
  } finally {
    await db.$client.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exit(await main());
}
