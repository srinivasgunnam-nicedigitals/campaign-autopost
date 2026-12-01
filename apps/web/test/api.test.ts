import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, api } from '../src/lib/api';

function respond(status: number, body: unknown, contentType = 'application/json') {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return vi.fn(
    async () => new Response(text, { status, headers: { 'content-type': contentType } }),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('api()', () => {
  it('returns the parsed body on success', async () => {
    vi.stubGlobal('fetch', respond(200, { email: 'a@b.co' }));
    await expect(api<{ email: string }>('/api/me')).resolves.toEqual({ email: 'a@b.co' });
  });

  it('calls same-origin with credentials included and a JSON content type for a body', async () => {
    const fetchMock = respond(200, { ok: true });
    vi.stubGlobal('fetch', fetchMock);
    await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ a: 1 }) });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/auth/login');
    expect(init.credentials).toBe('include');
    expect(new Headers(init.headers).get('content-type')).toBe('application/json');
  });

  it('does not set a JSON content type when there is no body', async () => {
    const fetchMock = respond(200, { ok: true });
    vi.stubGlobal('fetch', fetchMock);
    await api('/api/auth/logout', { method: 'POST' });
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(new Headers(init.headers).has('content-type')).toBe(false);
  });

  it('turns {error:{code,message}} into an ApiError', async () => {
    vi.stubGlobal(
      'fetch',
      respond(401, {
        error: { code: 'invalid_credentials', message: 'Email or password is wrong' },
      }),
    );
    const err = await api('/api/auth/login').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({
      status: 401,
      code: 'invalid_credentials',
      message: 'Email or password is wrong',
    });
  });

  it('falls back to a plain message when the error body is not the API shape', async () => {
    vi.stubGlobal('fetch', respond(502, '<html>Bad gateway</html>', 'text/html'));
    const err = await api('/api/me').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 502, code: 'http_502' });
    expect((err as ApiError).message).toMatch(/something went wrong/i);
  });

  it('turns a network failure into an ApiError with status 0', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
    );
    const err = await api('/api/me').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 0, code: 'network_error' });
  });

  it('returns undefined for a 204', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 204 })),
    );
    await expect(api('/api/auth/logout', { method: 'POST' })).resolves.toBeUndefined();
  });
});
