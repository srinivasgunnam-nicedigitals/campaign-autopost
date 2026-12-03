import { AiError, failureForStatus } from './types.js';

/** One JSON request to a provider. Failures keep only the kind, never the provider's text. */
export async function postJson<T>(
  fetchImpl: typeof fetch,
  url: string,
  headers: Record<string, string>,
  body: unknown,
): Promise<T> {
  let res: Response;
  try {
    res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(120_000),
    });
  } catch {
    throw new AiError('other');
  }
  if (!res.ok) throw new AiError(failureForStatus(res.status));
  try {
    return (await res.json()) as T;
  } catch {
    throw new AiError('other');
  }
}
