import { goLive, mustId, type PublishInput } from './common.js';

/** One video, one photo, or several photos on one Page post. Returns the post id. */
export async function publishFacebook(p: PublishInput): Promise<string> {
  const { graph, accountId, token, caption, media } = p;
  const [first] = media;
  if (first?.kind === 'video') {
    return goLive(() =>
      graph.post(`${accountId}/videos`, token, { file_url: first.url, description: caption }),
    );
  }
  if (media.length === 1 && first) {
    return goLive(() => graph.post(`${accountId}/photos`, token, { url: first.url, caption }));
  }
  const attached: { media_fbid: string }[] = [];
  for (const item of media) {
    // Unpublished uploads are invisible, so these can safely be repeated.
    const photo = await graph.post<{ id?: string }>(`${accountId}/photos`, token, {
      url: item.url,
      published: false,
    });
    attached.push({ media_fbid: mustId(photo) });
  }
  return goLive(() =>
    graph.post(`${accountId}/feed`, token, { message: caption, attached_media: attached }),
  );
}
