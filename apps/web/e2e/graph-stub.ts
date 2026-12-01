import { randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

// A stand-in for graph.facebook.com, answering exactly the calls the API makes
// (apps/api/src/meta/graph.ts, discover.ts, check.ts) and nothing else. The API's Graph client
// builds `${base}/${version}/${path}` and sends the key as `Authorization: Bearer <token>`.
// Never real Meta: the e2e API is started with META_GRAPH_BASE_URL pointing here.

export const STUB_VERSION = 'v21.0';
export const STUB_BUSINESS_ID = 'e2e-business';
/** The only system-user key the stub accepts. Fake, but treated like a secret in the specs. */
export const STUB_SYSTEM_TOKEN = 'e2e-stub-system-user-key-7c1d';
const PAGE_TOKEN = 'e2e-stub-page-key-4b9e';
export const STUB_PAGE_NAME = 'E2E Stub Page';
export const STUB_IG_NAME = 'e2e.stub.ig';

export interface GraphStub {
  url: string;
  pageId: string;
  igId: string;
  close(): Promise<void>;
}

const metaError = (code: number, message: string) => ({
  error: { message, type: 'OAuthException', code },
});

/**
 * Starts the stub on a free local port. The Page and Instagram ids are new each run: an assignment
 * left on a retired brand by an earlier run then never blocks this run's assignment.
 */
export async function startGraphStub(): Promise<GraphStub> {
  const suffix = randomBytes(4).toString('hex');
  const pageId = `e2e-page-${suffix}`;
  const igId = `e2e-ig-${suffix}`;
  let postN = 0;

  const routes = (
    method: string,
    path: string,
    token: string,
    query: URLSearchParams,
  ): [number, unknown] => {
    const system = token === STUB_SYSTEM_TOKEN;
    const page = token === PAGE_TOKEN;
    const badKey = (): [number, unknown] => [401, metaError(190, 'Invalid OAuth access token.')];

    // PUT /meta/connection validates the key with `me?fields=id,name`.
    if (method === 'GET' && path === 'me') {
      return system ? [200, { id: 'e2e-system-user', name: 'E2E System User' }] : badKey();
    }
    // The check reads the Page token live with the system-user key; nothing stores it.
    if (method === 'GET' && path === pageId && query.get('fields') === 'access_token') {
      return system ? [200, { id: pageId, access_token: PAGE_TOKEN }] : badKey();
    }
    // Discovery: Pages (with their tokens and linked Instagram accounts), then WhatsApp.
    if (method === 'GET' && path === 'me/accounts') {
      if (!system) return badKey();
      return [
        200,
        {
          data: [
            {
              id: pageId,
              name: STUB_PAGE_NAME,
              access_token: PAGE_TOKEN,
              instagram_business_account: { id: igId, username: STUB_IG_NAME },
            },
          ],
        },
      ];
    }
    if (
      method === 'GET' &&
      (path === `${STUB_BUSINESS_ID}/owned_whatsapp_business_accounts` ||
        path === `${STUB_BUSINESS_ID}/client_whatsapp_business_accounts`)
    ) {
      return system ? [200, { data: [] }] : badKey();
    }
    // The Facebook check: an unpublished Page post, then its delete. Both on the Page token.
    if (method === 'POST' && path === `${pageId}/feed`) {
      if (!page) return badKey();
      postN += 1;
      return [200, { id: `${pageId}_${postN}` }];
    }
    if (method === 'DELETE' && path.startsWith(`${pageId}_`)) {
      return page ? [200, { success: true }] : badKey();
    }
    // The Instagram check: a media container, never published. The image URL is a real MinIO
    // presign; the stub just accepts it.
    if (method === 'POST' && path === `${igId}/media`) {
      return page ? [200, { id: `e2e-container-${suffix}` }] : badKey();
    }
    return [400, metaError(100, `The e2e Graph stub has no answer for ${method} ${path}`)];
  };

  const prefix = `/${STUB_VERSION}/`;
  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    // Drain the body (the check posts JSON); nothing in it changes the answer.
    req.resume();
    req.on('end', () => {
      const url = new URL(req.url ?? '/', 'http://stub.local');
      const auth = req.headers.authorization ?? '';
      const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
      const [status, body] = url.pathname.startsWith(prefix)
        ? routes(req.method ?? 'GET', url.pathname.slice(prefix.length), token, url.searchParams)
        : [404, metaError(100, 'Unknown Graph version')];
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;

  return {
    url: `http://127.0.0.1:${port}`,
    pageId,
    igId,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
