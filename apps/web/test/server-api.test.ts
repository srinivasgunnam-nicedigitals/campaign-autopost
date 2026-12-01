import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// server-only throws outside a react-server bundle; next/headers and next/navigation need a
// request. Stand them in so serverApi's own logic can be tested directly.
vi.mock('server-only', () => ({}));
const cookieJar = new Map<string, string>();
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (cookieJar.has(name) ? { value: cookieJar.get(name) } : undefined),
  }),
}));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
  notFound: () => {
    throw new Error('NOT_FOUND');
  },
}));

const { ApiError } = await import('../src/lib/api');
const { SERVER_FALLBACK, serverApi } = await import('../src/lib/server-api');

beforeEach(() => {
  cookieJar.clear();
  cookieJar.set('sid', 'abc.def+/=');
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('serverApi()', () => {
  it('turns an unreachable API into a plain-English ApiError, never the raw fetch error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('fetch failed: connect ECONNREFUSED 127.0.0.1:4000');
      }),
    );
    const err = await serverApi('/api/me').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 0, code: 'network_error', message: SERVER_FALLBACK });
    expect(String((err as Error).message)).not.toContain('127.0.0.1');
  });

  it('maps a 5xx without a JSON error body to the fallback message', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('<html>Bad gateway</html>', { status: 502 })),
    );
    await expect(serverApi('/api/me')).rejects.toMatchObject({ status: 502, code: 'http_502' });
  });

  it('forwards only the sid cookie, encoded, with no caching', async () => {
    const fetchMock = vi.fn(async () => Response.json({ ok: true }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(serverApi('/api/me')).resolves.toEqual({ ok: true });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://127.0.0.1:4000/api/me');
    expect(init.cache).toBe('no-store');
    expect(new Headers(init.headers).get('cookie')).toBe(`sid=${encodeURIComponent('abc.def+/=')}`);
  });

  it('sends a rejected session, or no session, to /login', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 401 })),
    );
    await expect(serverApi('/api/me')).rejects.toThrow('REDIRECT /login');
    cookieJar.clear();
    await expect(serverApi('/api/me')).rejects.toThrow('REDIRECT /login');
  });
});
