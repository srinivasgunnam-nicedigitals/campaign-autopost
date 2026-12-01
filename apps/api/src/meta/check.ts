import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { type Db, eq, inArray, schema } from '@cap/db';
import type { AccountCheckResult } from '@cap/shared';
import { decryptToken, TokenKeyError } from '../crypto/tokens.js';
import type { Env } from '../env.js';
import type { Storage } from '../storage.js';
import type { Platform } from './discover.js';
import { type GraphClient, GraphError } from './graph.js';

export interface CheckDeps {
  db: Db;
  graph: GraphClient;
  storage: Storage;
  env: Pick<Env, 'TOKEN_ENC_KEY'>;
  now?: () => Date;
  log?: { warn(obj: object, msg: string): void };
}

export const CHECK_MESSAGES = {
  ok: 'Ready to post',
  auth: 'Meta no longer accepts our access key for this brand. Ask the Owner to reconnect.',
  permission:
    "Meta hasn't given us permission to post here yet. The Owner needs to add this account to our Business portfolio.",
  rate_limit: 'Meta is limiting requests right now. Try again in an hour.',
  other: "We couldn't reach Meta. Try again in a few minutes.",
  nameNotApproved: "Connected, but Meta hasn't approved the display name yet.",
  unreadableKey: "We can't read this brand's stored access key. Ask the Owner to reconnect.",
} as const;

const CHECK_TEXT = 'Connection check';
const PRESIGN_SECONDS = 600;

let checkImage: Promise<Buffer> | undefined;
// Read once per process; a failed read is not cached so the next check retries it.
function loadCheckImage(): Promise<Buffer> {
  checkImage ??= readFile(new URL('../../assets/check-image.jpg', import.meta.url)).catch(
    (err: unknown) => {
      checkImage = undefined;
      throw err;
    },
  );
  return checkImage;
}

function messageFor(err: unknown): string {
  if (err instanceof TokenKeyError) return CHECK_MESSAGES.unreadableKey;
  if (err instanceof GraphError) return CHECK_MESSAGES[err.kind];
  return CHECK_MESSAGES.other;
}

type AccountRow = typeof schema.workspaceAccounts.$inferSelect;

/**
 * Proves each assigned account can be posted to without anything becoming visible: an
 * unpublished Page post (deleted straight away), an Instagram media container that is never
 * published, and a read of the WhatsApp number. One account failing never stops the others.
 */
export async function checkWorkspace(
  deps: CheckDeps,
  workspaceId: string,
): Promise<AccountCheckResult> {
  const accounts = await deps.db
    .select()
    .from(schema.workspaceAccounts)
    .where(eq(schema.workspaceAccounts.workspaceId, workspaceId));
  if (accounts.length === 0) return [];

  const connectionIds = [...new Set(accounts.map((a) => a.connectionId))];
  const connections = await deps.db
    .select()
    .from(schema.metaConnections)
    .where(inArray(schema.metaConnections.id, connectionIds));
  const connEnc = new Map(connections.map((c) => [c.id, c.tokenEnc]));
  const key = deps.env.TOKEN_ENC_KEY;

  const decrypt = (enc: string | null | undefined) => {
    if (!enc) throw new TokenKeyError();
    return decryptToken(enc, key);
  };
  // Content publishing runs on the Page token; WhatsApp on the system-user token.
  const tokenFor = (a: AccountRow) =>
    a.platform === 'whatsapp' ? decrypt(connEnc.get(a.connectionId)) : decrypt(a.pageTokenEnc);

  const checkOne = async (a: AccountRow): Promise<string | null> => {
    const token = tokenFor(a);
    if (a.platform === 'facebook') return checkFacebook(deps, a.externalId, token);
    if (a.platform === 'instagram') return checkInstagram(deps, a.externalId, token);
    return checkWhatsapp(deps, a.externalId, token);
  };

  const results: AccountCheckResult = [];
  for (const a of accounts) {
    try {
      const problem = await checkOne(a);
      results.push(
        problem
          ? { platform: a.platform as Platform, ok: false, message: problem }
          : { platform: a.platform as Platform, ok: true, message: CHECK_MESSAGES.ok },
      );
    } catch (err) {
      deps.log?.warn(
        {
          platform: a.platform,
          externalId: a.externalId,
          kind: err instanceof GraphError ? err.kind : err instanceof Error ? err.name : 'unknown',
          code: err instanceof GraphError ? err.code : undefined,
        },
        'account check failed',
      );
      results.push({ platform: a.platform as Platform, ok: false, message: messageFor(err) });
    }
  }

  const allOk = results.every((r) => r.ok);
  const now = (deps.now ?? (() => new Date()))();
  await deps.db
    .update(schema.metaConnections)
    .set({ lastCheckedAt: now, lastCheckOk: allOk })
    .where(inArray(schema.metaConnections.id, connectionIds));

  const order: Record<string, number> = { facebook: 0, instagram: 1, whatsapp: 2 };
  return results.sort((x, y) => (order[x.platform] ?? 9) - (order[y.platform] ?? 9));
}

async function checkFacebook(deps: CheckDeps, pageId: string, token: string) {
  const created = await deps.graph.post<{ id?: string }>(`${pageId}/feed`, token, {
    message: CHECK_TEXT,
    published: false,
  });
  const postId = created?.id;
  if (!postId) throw new GraphError('Meta returned no post id', 200, undefined, undefined, 'other');
  // The post is unpublished, so nobody sees it; a failed delete leaves it hidden and is logged,
  // not reported, since the create already proved we can post here.
  await deps.graph.del(postId, token).catch((err: unknown) => {
    deps.log?.warn(
      { pageId, kind: err instanceof GraphError ? err.kind : 'unknown' },
      'could not delete the connection-check post',
    );
  });
  return null;
}

async function checkInstagram(deps: CheckDeps, igId: string, token: string) {
  const objectKey = `checks/${randomUUID()}.jpg`;
  await deps.storage.putObject(objectKey, await loadCheckImage(), 'image/jpeg');
  try {
    const imageUrl = await deps.storage.presignGet(objectKey, PRESIGN_SECONDS);
    // Creating the container proves access; media_publish is never called, so nothing appears.
    await deps.graph.post(`${igId}/media`, token, { image_url: imageUrl, caption: CHECK_TEXT });
    return null;
  } finally {
    await deps.storage.deleteObject(objectKey).catch((err: unknown) => {
      deps.log?.warn(
        { objectKey, kind: err instanceof Error ? err.name : 'unknown' },
        'could not delete the check image',
      );
    });
  }
}

async function checkWhatsapp(deps: CheckDeps, phoneId: string, token: string) {
  const phone = await deps.graph.get<{ name_status?: string }>(phoneId, token, {
    fields: 'display_phone_number,verified_name,quality_rating,name_status',
  });
  return phone?.name_status === 'APPROVED' ? null : CHECK_MESSAGES.nameNotApproved;
}
