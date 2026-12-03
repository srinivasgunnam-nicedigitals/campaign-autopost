import { and, type Db, eq, schema } from '@cap/db';
import type { PostPlatform } from '@cap/shared';
import type { GraphClient } from './graph.js';
import { fetchPageToken } from './page-token.js';
import { decryptToken } from './tokens.js';

export type AccountTokenResult =
  | { ok: true; accountId: string; token: string }
  | { ok: false; reason: 'no_account' | 'reassign' };

/**
 * The brand's account on a platform and a live Page token for it, read with the stored
 * system-user token. Page tokens are never stored.
 */
export async function brandAccountToken(
  deps: { db: Db; graph: GraphClient; encKey: string },
  workspaceId: string,
  platform: PostPlatform,
): Promise<AccountTokenResult> {
  const [account] = await deps.db
    .select()
    .from(schema.workspaceAccounts)
    .where(
      and(
        eq(schema.workspaceAccounts.workspaceId, workspaceId),
        eq(schema.workspaceAccounts.platform, platform),
      ),
    )
    .limit(1);
  if (!account) return { ok: false, reason: 'no_account' };
  const [connection] = await deps.db
    .select()
    .from(schema.metaConnections)
    .where(eq(schema.metaConnections.id, account.connectionId));
  const pageId = platform === 'instagram' ? account.linkedPageId : account.externalId;
  if (!connection || !pageId) return { ok: false, reason: 'reassign' };
  const systemToken = decryptToken(connection.tokenEnc, deps.encKey);
  const token = await fetchPageToken(deps.graph, pageId, systemToken);
  return { ok: true, accountId: account.externalId, token };
}
