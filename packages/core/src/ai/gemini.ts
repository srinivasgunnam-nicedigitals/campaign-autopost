import { postJson } from './http.js';
import { AiError, type AiProvider } from './types.js';

// Inline data is capped per request; bigger videos are sent as still frames instead.
const INLINE_VIDEO_BYTES = 14 * 1024 * 1024;

interface GeminiReply {
  candidates?: { content?: { parts?: { text?: string }[] } }[];
}

export function geminiProvider(apiKey: string, model: string, fetchImpl = fetch): AiProvider {
  return {
    readsVideo: (bytes) => bytes <= INLINE_VIDEO_BYTES,
    async generate({ system, text, media, schema }) {
      const reply = await postJson<GeminiReply>(
        fetchImpl,
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        { 'x-goog-api-key': apiKey },
        {
          systemInstruction: {
            parts: [{ text: `${system}\nReply with JSON matching: ${JSON.stringify(schema)}` }],
          },
          contents: [
            {
              role: 'user',
              parts: [
                ...media.map((m) => ({
                  inlineData: { mimeType: m.contentType, data: m.data.toString('base64') },
                })),
                { text },
              ],
            },
          ],
          generationConfig: { responseMimeType: 'application/json' },
        },
      );
      const out = reply.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('');
      if (!out) throw new AiError('refused');
      return out;
    },
  };
}
