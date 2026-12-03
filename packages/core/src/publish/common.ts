import { type GraphClient, GraphError } from '../graph.js';

/** Meta may or may not have the post. Retrying could post it twice, so a person has to look. */
export class UncertainPublishError extends Error {
  constructor() {
    super('publish outcome unknown');
    this.name = 'UncertainPublishError';
  }
}

/** Nothing will change by trying again; the message is for the team. */
export class PermanentPublishError extends Error {}

export interface PublishInput {
  graph: GraphClient;
  /** The account's id: a Page id or an Instagram user id. */
  accountId: string;
  token: string;
  caption: string;
  altText: string;
  media: { kind: 'image' | 'video'; url: string }[];
  sleep: (ms: number) => Promise<void>;
  /** A container made by an earlier attempt, if any. */
  containerId: string | null;
  saveContainer: (id: string) => Promise<void>;
}

export function mustId(res: { id?: string } | undefined): string {
  if (!res?.id) throw new GraphError('Meta returned no id', 200, undefined, undefined, 'other');
  return res.id;
}

/**
 * Wraps the one call that makes a post visible. A clear refusal from Meta (4xx) is safe to retry;
 * anything else (no answer, a server error, an answer with no id) leaves the outcome unknown.
 */
export async function goLive(call: () => Promise<{ id?: string; post_id?: string }>) {
  try {
    const res = await call();
    const id = res?.post_id ?? res?.id;
    if (!id) throw new UncertainPublishError();
    return id;
  } catch (err) {
    if (err instanceof GraphError && err.status >= 400 && err.status < 500) throw err;
    throw new UncertainPublishError();
  }
}
