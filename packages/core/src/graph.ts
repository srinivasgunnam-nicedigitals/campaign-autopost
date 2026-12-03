export type GraphErrorKind = 'auth' | 'permission' | 'rate_limit' | 'other';

export class GraphError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: number | undefined,
    readonly subcode: number | undefined,
    readonly kind: GraphErrorKind,
  ) {
    super(message);
    this.name = 'GraphError';
  }
}

export interface GraphClient {
  get<T>(path: string, token: string, query?: Record<string, string>): Promise<T>;
  post<T>(path: string, token: string, body: unknown): Promise<T>;
  del(path: string, token: string): Promise<void>;
}

function kindFor(code: number | undefined): GraphErrorKind {
  if (code === undefined) return 'other';
  if (code === 190) return 'auth';
  if (code === 10 || (code >= 200 && code <= 299)) return 'permission';
  if (code === 4 || code === 17 || code === 32 || code === 613) return 'rate_limit';
  return 'other';
}

export function createGraphClient(opts: {
  baseUrl: string;
  version: string;
  fetchImpl?: typeof fetch;
  /** Publishing a video takes far longer than a lookup. */
  timeoutMs?: number;
}): GraphClient {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const base = opts.baseUrl.replace(/\/+$/, '');

  async function request(
    method: string,
    path: string,
    token: string,
    opt: { query?: Record<string, string>; body?: unknown } = {},
  ): Promise<unknown> {
    let url = `${base}/${opts.version}/${path.replace(/^\/+/, '')}`;
    if (opt.query) url += `?${new URLSearchParams(opt.query).toString()}`;
    const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
    if (opt.body !== undefined) headers['Content-Type'] = 'application/json';

    let res: Response;
    let text: string;
    try {
      res = await fetchImpl(url, {
        method,
        headers,
        body: opt.body === undefined ? undefined : JSON.stringify(opt.body),
        signal: AbortSignal.timeout(opts.timeoutMs ?? 15_000),
      });
      // The timeout also covers streaming the body, so read it inside the same mapping.
      text = await res.text();
    } catch {
      // Never forward the underlying message: it can echo request details.
      throw new GraphError('Could not reach Meta', 0, undefined, undefined, 'other');
    }

    let json: unknown;
    try {
      json = text ? JSON.parse(text) : undefined;
    } catch {
      json = undefined;
    }

    const e = (json as { error?: Record<string, unknown> } | undefined)?.error;
    if (!res.ok || (e && typeof e === 'object')) {
      if (e && typeof e === 'object') {
        const code = typeof e.code === 'number' ? e.code : undefined;
        const subcode = typeof e.error_subcode === 'number' ? e.error_subcode : undefined;
        const message = typeof e.message === 'string' ? e.message : `Meta returned ${res.status}`;
        // Backstop: Meta should never echo the token, but never forward it if it does.
        const safe = token ? message.split(token).join('[redacted]') : message;
        throw new GraphError(safe, res.status, code, subcode, kindFor(code));
      }
      throw new GraphError(
        `Meta returned ${res.status}`,
        res.status,
        undefined,
        undefined,
        'other',
      );
    }
    return json;
  }

  return {
    get: async <T>(path: string, token: string, query?: Record<string, string>) =>
      (await request('GET', path, token, { query })) as T,
    post: async <T>(path: string, token: string, body: unknown) =>
      (await request('POST', path, token, { body })) as T,
    async del(path, token) {
      await request('DELETE', path, token);
    },
  };
}
