import { type GraphClient, GraphError } from './graph.js';

export type Platform = 'facebook' | 'instagram' | 'whatsapp';

interface AssetBase {
  externalId: string;
  displayName: string;
}

/**
 * Something the system-user token can post to. Facebook and Instagram publishing run on a Page
 * token (an Instagram account uses the token of its linked Page). Discovery keeps no token, only
 * whether Meta handed one over (`pageAccess`): the token is fetched live where it is used, so a
 * reconnect with a new system-user token is all a lost key or a rotation ever needs.
 */
export type Asset =
  | (AssetBase & { platform: 'facebook'; pageAccess: boolean })
  | (AssetBase & { platform: 'instagram'; linkedPageId: string; pageAccess: boolean })
  | (AssetBase & { platform: 'whatsapp' });

interface Paged<T> {
  data?: T[];
  paging?: { cursors?: { after?: string }; next?: string };
}

interface PageRow {
  id: string;
  name: string;
  access_token?: string;
  instagram_business_account?: { id: string; username?: string };
}

interface PhoneRow {
  id: string;
  display_phone_number?: string;
  verified_name?: string;
}

// A business with more than this many pages of anything is not a case Phase 1 serves;
// the cap only stops a misbehaving cursor from looping forever.
const MAX_PAGES = 20;

async function all<T>(
  graph: GraphClient,
  path: string,
  token: string,
  query: Record<string, string> = {},
): Promise<T[]> {
  const out: T[] = [];
  let after: string | undefined;
  for (let i = 0; i < MAX_PAGES; i++) {
    const res = await graph.get<Paged<T>>(path, token, after ? { ...query, after } : query);
    out.push(...(res?.data ?? []));
    after = res?.paging?.next ? res.paging.cursors?.after : undefined;
    if (!after) break;
  }
  return out;
}

/**
 * Reads a Page's token live with the system-user token. A Page Meta gives no token for is a
 * permission problem on Meta's side (the Page is not shared with our system user with the right
 * tasks), not a dead key, so it is reported as such.
 */
export async function fetchPageToken(
  graph: GraphClient,
  pageId: string,
  systemToken: string,
): Promise<string> {
  const page = await graph.get<{ access_token?: string }>(pageId, systemToken, {
    fields: 'access_token',
  });
  if (!page?.access_token) {
    throw new GraphError('Meta returned no Page token', 200, undefined, undefined, 'permission');
  }
  return page.access_token;
}

export async function discoverAssets(
  graph: GraphClient,
  token: string,
  businessId: string,
): Promise<Asset[]> {
  const assets: Asset[] = [];

  const pages = await all<PageRow>(graph, 'me/accounts', token, {
    fields: 'id,name,access_token,instagram_business_account{id,username}',
  });
  for (const p of pages) {
    const pageAccess = Boolean(p.access_token);
    assets.push({ platform: 'facebook', externalId: p.id, displayName: p.name, pageAccess });
    const ig = p.instagram_business_account;
    if (ig) {
      assets.push({
        platform: 'instagram',
        externalId: ig.id,
        displayName: ig.username ?? p.name,
        linkedPageId: p.id,
        pageAccess,
      });
    }
  }

  // A WABA can appear as both owned and client-shared; read its numbers once.
  const wabaIds = new Set<string>();
  for (const edge of ['owned_whatsapp_business_accounts', 'client_whatsapp_business_accounts']) {
    for (const w of await all<{ id: string }>(graph, `${businessId}/${edge}`, token)) {
      wabaIds.add(w.id);
    }
  }
  for (const wabaId of wabaIds) {
    const phones = await all<PhoneRow>(graph, `${wabaId}/phone_numbers`, token, {
      fields: 'id,display_phone_number,verified_name',
    });
    for (const ph of phones) {
      const name = ph.verified_name ?? ph.id;
      assets.push({
        platform: 'whatsapp',
        externalId: ph.id,
        displayName: ph.display_phone_number ? `${name} (${ph.display_phone_number})` : name,
      });
    }
  }
  return assets;
}
