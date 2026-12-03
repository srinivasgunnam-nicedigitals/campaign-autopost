import { postJson } from './http.js';
import { AiError, type AiProvider } from './types.js';

interface OpenAiReply {
  choices?: { message?: { content?: string | null } }[];
}

export function openaiProvider(apiKey: string, model: string, fetchImpl = fetch): AiProvider {
  return {
    readsVideo: () => false,
    async generate({ system, text, media, schema }) {
      const reply = await postJson<OpenAiReply>(
        fetchImpl,
        'https://api.openai.com/v1/chat/completions',
        { Authorization: `Bearer ${apiKey}` },
        {
          model,
          response_format: { type: 'json_object' },
          messages: [
            {
              role: 'system',
              content: `${system}\nReply with JSON matching: ${JSON.stringify(schema)}`,
            },
            {
              role: 'user',
              content: [
                { type: 'text', text },
                ...media.map((m) => ({
                  type: 'image_url',
                  image_url: { url: `data:${m.contentType};base64,${m.data.toString('base64')}` },
                })),
              ],
            },
          ],
        },
      );
      const out = reply.choices?.[0]?.message?.content;
      if (!out) throw new AiError('refused');
      return out;
    },
  };
}
