import { describe, expect, it } from 'vitest';
import { loadEnv } from '../src/env.js';
import { testEnvSource } from './helpers/app.js';

const valid = {
  DATABASE_URL: 'postgres://u:p@localhost:5432/db',
  REDIS_URL: 'redis://localhost:6379',
  TOKEN_ENC_KEY: Buffer.alloc(32, 1).toString('base64'),
  APP_URL: 'http://localhost:3000',
  S3_ENDPOINT: 'http://minio:9000',
  S3_PUBLIC_ENDPOINT: 'http://localhost:9000',
  S3_ACCESS_KEY: 'a',
  S3_SECRET_KEY: 'b',
  S3_BUCKET: 'cap',
  SMTP_URL: 'smtp://localhost:1025',
  MAIL_FROM: 'cap@example.com',
  META_GRAPH_VERSION: 'v21.0',
  META_BUSINESS_ID: '123',
};

describe('loadEnv', () => {
  it('throws naming DATABASE_URL when env is empty', () => {
    expect(() => loadEnv({})).toThrow(/DATABASE_URL/);
  });

  it('needs no SESSION_SECRET: sessions are random tokens, and cookies are not signed', () => {
    expect(() => loadEnv(valid)).not.toThrow();
    expect(loadEnv(valid)).not.toHaveProperty('SESSION_SECRET');
  });

  it('defaults META_GRAPH_BASE_URL', () => {
    expect(loadEnv(valid).META_GRAPH_BASE_URL).toBe('https://graph.facebook.com');
  });

  it('rejects a TOKEN_ENC_KEY that is not 32 bytes without printing it', () => {
    const bad = Buffer.alloc(16, 7).toString('base64');
    let message = '';
    try {
      loadEnv({ ...valid, TOKEN_ENC_KEY: bad });
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toMatch(/TOKEN_ENC_KEY/);
    expect(message).toMatch(/32 bytes/);
    expect(message).not.toContain(bad);
  });
});

describe('production placeholders', () => {
  it('refuses to start with the example storage keys, naming them but not their values', () => {
    const src = {
      ...testEnvSource,
      NODE_ENV: 'production',
      S3_SECRET_KEY: 'change-me-minio-secret',
    };
    expect(() => loadEnv(src)).toThrow(/S3_SECRET_KEY: still has the example placeholder/);
    expect(() => loadEnv(src)).not.toThrow(/change-me-minio-secret/);
  });
});
