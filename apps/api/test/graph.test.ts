import { describe, expect, it } from 'vitest';
import { createGraphClient, GraphError } from '../src/meta/graph.js';

const TOKEN = 'EAAB-super-secret';
const base = { baseUrl: 'https://graph.example.com', version: 'v21.0' };

function fakeFetch(status: number, body: unknown, raw = false) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchImpl = (async (url: string | URL, init: RequestInit) => {
    calls.push({ url: String(url), init });
    return new Response(raw ? (body as string) : JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
}

const hdr = (init: RequestInit, name: string) => new Headers(init.headers).get(name);

describe('graph client', () => {
  it('returns JSON on success; token in Authorization header only', async () => {
    const { fetchImpl, calls } = fakeFetch(200, { id: '1' });
    const g = createGraphClient({ ...base, fetchImpl });
    expect(await g.get('/me/accounts', TOKEN, { fields: 'id,name' })).toEqual({ id: '1' });
    const c = calls[0] as { url: string; init: RequestInit };
    expect(c.url).toBe('https://graph.example.com/v21.0/me/accounts?fields=id%2Cname');
    expect(c.url).not.toContain(TOKEN);
    expect(hdr(c.init, 'authorization')).toBe(`Bearer ${TOKEN}`);
  });

  it('post sends a JSON body', async () => {
    const { fetchImpl, calls } = fakeFetch(200, { id: '2' });
    const g = createGraphClient({ ...base, fetchImpl });
    await g.post('123/feed', TOKEN, { message: 'hi' });
    const c = calls[0] as { url: string; init: RequestInit };
    expect(c.url).toBe('https://graph.example.com/v21.0/123/feed');
    expect(c.init.method).toBe('POST');
    expect(c.init.body).toBe(JSON.stringify({ message: 'hi' }));
    expect(hdr(c.init, 'content-type')).toBe('application/json');
  });

  it('del issues DELETE', async () => {
    const { fetchImpl, calls } = fakeFetch(200, { success: true });
    await createGraphClient({ ...base, fetchImpl }).del('123', TOKEN);
    expect(calls[0]?.init.method).toBe('DELETE');
  });

  it.each([
    [190, 'auth'],
    [10, 'permission'],
    [200, 'permission'],
    [299, 'permission'],
    [4, 'rate_limit'],
    [17, 'rate_limit'],
    [32, 'rate_limit'],
    [613, 'rate_limit'],
    [1, 'other'],
  ])('maps code %i to kind %s', async (code, kind) => {
    const { fetchImpl } = fakeFetch(400, {
      error: { message: 'boom', type: 'OAuthException', code, error_subcode: 33 },
    });
    const err = await createGraphClient({ ...base, fetchImpl })
      .get('x', TOKEN)
      .catch((e) => e);
    expect(err).toBeInstanceOf(GraphError);
    expect(err).toMatchObject({ kind, code, subcode: 33, status: 400, message: 'boom' });
  });

  it('non-JSON error body -> other with status', async () => {
    const { fetchImpl } = fakeFetch(502, '<html>bad gateway</html>', true);
    const err = await createGraphClient({ ...base, fetchImpl })
      .get('x', TOKEN)
      .catch((e) => e);
    expect(err).toMatchObject({ kind: 'other', status: 502 });
  });

  it('network failure -> other, status 0, no token in message', async () => {
    const fetchImpl = (async () => {
      throw new TypeError(`fetch failed ${TOKEN}`);
    }) as unknown as typeof fetch;
    const err = await createGraphClient({ ...base, fetchImpl })
      .get('x', TOKEN)
      .catch((e) => e);
    expect(err).toBeInstanceOf(GraphError);
    expect(err).toMatchObject({ kind: 'other', status: 0 });
    expect((err as Error).message).not.toContain(TOKEN);
  });

  it('body stream failure after headers -> GraphError other, status 0', async () => {
    const fetchImpl = (async () => {
      const body = new ReadableStream({
        start(c) {
          c.error(new TypeError('terminated'));
        },
      });
      return new Response(body, { status: 200 });
    }) as unknown as typeof fetch;
    const err = await createGraphClient({ ...base, fetchImpl })
      .get('x', TOKEN)
      .catch((e) => e);
    expect(err).toBeInstanceOf(GraphError);
    expect(err).toMatchObject({ kind: 'other', status: 0 });
  });

  it('redacts the token from forwarded Meta messages', async () => {
    const { fetchImpl } = fakeFetch(400, {
      error: { message: `Invalid token ${TOKEN} here`, code: 190 },
    });
    const err = await createGraphClient({ ...base, fetchImpl })
      .get('x', TOKEN)
      .catch((e) => e);
    expect((err as Error).message).toBe('Invalid token [redacted] here');
    expect((err as GraphError).kind).toBe('auth');
  });

  it('2xx body carrying an error object becomes a GraphError', async () => {
    const { fetchImpl } = fakeFetch(200, { error: { message: 'denied', code: 200 } });
    const err = await createGraphClient({ ...base, fetchImpl })
      .get('x', TOKEN)
      .catch((e) => e);
    expect(err).toBeInstanceOf(GraphError);
    expect(err).toMatchObject({ kind: 'permission', code: 200, status: 200 });
  });
});
