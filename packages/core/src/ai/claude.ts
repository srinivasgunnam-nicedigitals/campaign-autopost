import Anthropic from '@anthropic-ai/sdk';
import { AiError, type AiProvider, failureForStatus } from './types.js';

export const CLAUDE_DEFAULT_MODEL = 'claude-opus-5-5';

export function claudeProvider(apiKey: string, model: string): AiProvider {
  const client = new Anthropic({ apiKey, timeout: 120_000 });
  return {
    readsVideo: () => false,
    async generate({ system, text, media, schema }) {
      let response: Anthropic.Beta.BetaMessage;
      try {
        response = await client.beta.messages.create({
          model,
          max_tokens: 16_000,
          // If a safety check declines the request, the API retries it on a fallback model.
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          output_config: { effort: 'medium', format: { type: 'json_schema', schema } },
          system,
          messages: [
            {
              role: 'user',
              content: [
                ...media.map((m) => ({
                  type: 'image' as const,
                  source: {
                    type: 'base64' as const,
                    media_type: 'image/jpeg' as const,
                    data: m.data.toString('base64'),
                  },
                })),
                { type: 'text' as const, text },
              ],
            },
          ],
        });
      } catch (err) {
        throw new AiError(
          failureForStatus(err instanceof Anthropic.APIError ? err.status : undefined),
        );
      }
      if (response.stop_reason === 'refusal') throw new AiError('refused');
      return response.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
    },
  };
}
