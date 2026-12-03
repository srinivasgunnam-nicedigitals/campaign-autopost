import { type GraphClient, GraphError } from './graph.js';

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
