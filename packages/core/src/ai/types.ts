export interface AiMedia {
  contentType: string;
  data: Buffer;
}

export interface AiRequest {
  system: string;
  text: string;
  media: AiMedia[];
  /** JSON Schema of the reply. */
  schema: Record<string, unknown>;
}

export interface AiProvider {
  /** Whether this video can be sent as it is; otherwise still frames are sent. */
  readsVideo(bytes: number): boolean;
  /** Returns the model's reply text, expected to be JSON matching `schema`. */
  generate(request: AiRequest): Promise<string>;
}

export type AiFailure = 'key' | 'busy' | 'refused' | 'other';

/** Carries no provider text: it can echo the request or the key. */
export class AiError extends Error {
  constructor(readonly kind: AiFailure) {
    super(`AI request failed: ${kind}`);
    this.name = 'AiError';
  }
}

export const failureForStatus = (status: number | undefined): AiFailure =>
  status === 401 || status === 403 ? 'key' : status === 429 || status === 529 ? 'busy' : 'other';
