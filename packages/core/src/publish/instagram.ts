import { GraphError } from '../graph.js';
import { goLive, mustId, type PublishInput, UncertainPublishError } from './common.js';

const POLL_MS = 5000;
const POLLS = 60;

const meta = (message: string) => new GraphError(message, 200, undefined, undefined, 'other');

async function containerStatus(p: PublishInput, id: string) {
  const res = await p.graph.get<{ status_code?: string }>(id, p.token, { fields: 'status_code' });
  return res?.status_code;
}

async function waitUntilReady(p: PublishInput, id: string) {
  for (let i = 0; i < POLLS; i++) {
    const status = await containerStatus(p, id);
    if (status === 'FINISHED' || status === 'PUBLISHED') return;
    if (status === 'ERROR' || status === 'EXPIRED') throw meta('Instagram rejected the media');
    await p.sleep(POLL_MS);
  }
  throw meta('Instagram is still processing the media');
}

async function createContainer(p: PublishInput): Promise<string> {
  const create = async (body: Record<string, unknown>) =>
    mustId(await p.graph.post<{ id?: string }>(`${p.accountId}/media`, p.token, body));
  const [first] = p.media;
  if (!first) throw meta('no media');
  if (first.kind === 'video') {
    return create({ media_type: 'REELS', video_url: first.url, caption: p.caption });
  }
  if (p.media.length === 1) {
    return create({
      image_url: first.url,
      caption: p.caption,
      ...(p.altText ? { alt_text: p.altText } : {}),
    });
  }
  const children: string[] = [];
  for (const item of p.media) {
    const child = await create({ image_url: item.url, is_carousel_item: true });
    await waitUntilReady(p, child);
    children.push(child);
  }
  return create({ media_type: 'CAROUSEL', children: children.join(','), caption: p.caption });
}

/** Photo, carousel or Reel: build a container, wait for Instagram to process it, publish. */
export async function publishInstagram(p: PublishInput): Promise<string> {
  let container = p.containerId;
  if (container) {
    const status = await containerStatus(p, container);
    // An earlier attempt got through even though we were told it failed.
    if (status === 'PUBLISHED') return container;
    if (status === 'ERROR' || status === 'EXPIRED') container = null;
  }
  if (!container) {
    container = await createContainer(p);
    await p.saveContainer(container);
  }
  await waitUntilReady(p, container);
  const id = container;
  try {
    return await goLive(() =>
      p.graph.post(`${p.accountId}/media_publish`, p.token, { creation_id: id }),
    );
  } catch (err) {
    if (!(err instanceof UncertainPublishError)) throw err;
    // Instagram can tell us whether the container was used.
    const status = await containerStatus(p, id).catch(() => undefined);
    if (status === 'PUBLISHED') return id;
    throw err;
  }
}
