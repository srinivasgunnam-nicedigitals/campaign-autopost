import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadEnv } from '../src/env.js';

// No DB needed: nothing under test touches it.
async function app() {
  const env = loadEnv({
    DATABASE_URL: 'postgres://u:p@localhost:5432/db',
    REDIS_URL: 'redis://localhost:6379',
    SESSION_SECRET: 'x'.repeat(32),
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
  });
  return buildApp({
    env,
    db: {} as never,
    queue: { enqueue: async () => {} },
    graph: {} as never,
    storage: {} as never,
    logger: false,
  });
}

describe('app', () => {
  it('GET /api/health returns ok', async () => {
    const a = await app();
    const res = await a.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
    await a.close();
  });

  it('unknown route returns the 404 error shape', async () => {
    const a = await app();
    const res = await a.inject({ method: 'GET', url: '/api/nope' });
    expect(res.statusCode).toBe(404);
    const body = res.json();
    expect(body.error.code).toBe('not_found');
    expect(typeof body.error.message).toBe('string');
    await a.close();
  });

  it('5xx does not leak internals', async () => {
    const a = await app();
    a.get('/api/boom', async () => {
      throw new Error('secret db password leaked');
    });
    const res = await a.inject({ method: 'GET', url: '/api/boom' });
    expect(res.statusCode).toBe(500);
    expect(res.json().error.code).toBe('internal_error');
    expect(res.body).not.toContain('secret');
    await a.close();
  });
});
