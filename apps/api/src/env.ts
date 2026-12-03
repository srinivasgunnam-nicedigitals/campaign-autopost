import { z } from 'zod';

const nonEmpty = z.string().min(1);

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  // Reverse-proxy hops to trust for the client IP; 0 trusts none.
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(0),
  DATABASE_URL: nonEmpty,
  REDIS_URL: nonEmpty,
  // Never echo the value: the message only states the rule.
  TOKEN_ENC_KEY: z.string().refine((v) => Buffer.from(v, 'base64').length === 32, {
    message: 'must be base64 that decodes to exactly 32 bytes',
  }),
  APP_URL: z.string().url(),
  S3_ENDPOINT: z.string().url(),
  S3_PUBLIC_ENDPOINT: z.string().url(),
  S3_ACCESS_KEY: nonEmpty,
  S3_SECRET_KEY: nonEmpty,
  S3_BUCKET: nonEmpty,
  SMTP_URL: nonEmpty,
  MAIL_FROM: nonEmpty,
  META_GRAPH_VERSION: nonEmpty,
  // Tests point this at a stub server.
  META_GRAPH_BASE_URL: z.string().url().default('https://graph.facebook.com'),
  META_BUSINESS_ID: nonEmpty,
  // AI drafts are off until both are set; people then write captions themselves.
  AI_PROVIDER: z.enum(['', 'claude', 'gemini', 'openai']).default(''),
  AI_API_KEY: z.string().default(''),
});

const PLACEHOLDER = /change-me/i;
const SECRETS = ['DATABASE_URL', 'S3_ACCESS_KEY', 'S3_SECRET_KEY'] as const;

export type Env = z.infer<typeof schema>;

/** Validates configuration and fails fast, listing every bad variable by name (never by value). */
export function loadEnv(src: Record<string, string | undefined> = process.env): Env {
  const result = schema.safeParse(src);
  const placeholders =
    src.NODE_ENV === 'production'
      ? SECRETS.filter((k) => PLACEHOLDER.test(src[k] ?? '')).map(
          (k) => `${k}: still has the example placeholder`,
        )
      : [];
  if (result.success && placeholders.length === 0) return result.data;
  const lines = [
    ...(result.error?.issues ?? []).map((i) => `${i.path.join('.') || '(env)'}: ${i.message}`),
    ...placeholders,
  ];
  throw new Error(`Invalid environment configuration:\n${lines.join('\n')}`);
}
