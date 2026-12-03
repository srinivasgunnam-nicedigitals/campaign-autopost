import { CLAUDE_DEFAULT_MODEL, claudeProvider } from './claude.js';
import { geminiProvider } from './gemini.js';
import { openaiProvider } from './openai.js';
import type { AiProvider } from './types.js';

export interface AiEnv {
  AI_PROVIDER?: string;
  AI_API_KEY?: string;
  AI_MODEL?: string;
}

/** The configured provider, or null when AI drafts are switched off. */
export function createAiProvider(env: AiEnv): AiProvider | null {
  const { AI_PROVIDER: name, AI_API_KEY: key, AI_MODEL: model } = env;
  if (!name || !key) return null;
  if (name === 'claude') return claudeProvider(key, model || CLAUDE_DEFAULT_MODEL);
  if (name !== 'gemini' && name !== 'openai') {
    throw new Error('AI_PROVIDER must be claude, gemini or openai');
  }
  // Their model names change often, so we never guess one.
  if (!model) throw new Error(`AI_MODEL is required when AI_PROVIDER is ${name}`);
  return name === 'gemini' ? geminiProvider(key, model) : openaiProvider(key, model);
}
