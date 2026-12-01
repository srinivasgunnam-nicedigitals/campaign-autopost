import { DrizzleQueryError } from '@cap/db';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { buildApp } from '../src/app.js';
import { loadEnv } from '../src/env.js';
import { testEnvSource } from './helpers/app.js';

function must<T>(v: T | undefined | null): T {
  if (v === undefined || v === null) throw new Error('expected a value');
  return v;
}

async function app(extra: { logStream?: { write(c: string): void } } = {}) {
  return buildApp({
    env: loadEnv(testEnvSource),
    db: {} as never,
    queue: { enqueue: async () => {} },
    graph: {} as never,
    storage: {} as never,
    ...(extra.logStream ? { logStream: extra.logStream } : { logger: false }),
  });
}

describe('error mapping', () => {
  it('maps zod body failures to 400 invalid_request in plain English', async () => {
    const a = await app();
    a.post('/api/echo', { schema: { body: z.object({ name: z.string().min(1) }) } }, async () => ({
      ok: true,
    }));
    const res = await a.inject({ method: 'POST', url: '/api/echo', payload: { name: 5 } });
    expect(res.statusCode).toBe(400);
    const { error } = res.json();
    expect(error.code).toBe('invalid_request');
    expect(error.message).toMatch(/not valid/);
    expect(error.message).toContain('name');
    await a.close();
  });

  it('maps Fastify own 4xx (empty JSON body) to bad_request', async () => {
    const a = await app();
    a.post('/api/echo', async () => ({ ok: true }));
    const res = await a.inject({
      method: 'POST',
      url: '/api/echo',
      headers: { 'content-type': 'application/json' },
      payload: '',
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({
      error: { code: 'bad_request', message: "We couldn't read that request." },
    });
    await a.close();
  });
});

describe('log redaction', () => {
  it('censors top-level and nested secrets', async () => {
    const lines: string[] = [];
    const a = await app({ logStream: { write: (c) => void lines.push(c) } });
    a.log.info({
      password: 'pw-top',
      token: 'tok-top',
      user: { password: 'pw-nested', token: 'tok-nested', accessToken: 'at-nested' },
      headers: { authorization: 'Bearer abc-nested', cookie: 'sid-nested' },
      meta: { secret: 'sec-nested' },
    });
    await a.close();
    const out = lines.join('');
    for (const leaked of [
      'pw-top',
      'tok-top',
      'pw-nested',
      'tok-nested',
      'at-nested',
      'abc-nested',
      'sid-nested',
      'sec-nested',
    ]) {
      expect(out).not.toContain(leaked);
    }
    expect(out).toContain('[Redacted]');
  });

  it('does not relabel a non-400 Fastify error as bad_request', async () => {
    const a = await app();
    a.get('/api/big', async () => {
      throw Object.assign(new Error('too big'), {
        statusCode: 413,
        code: 'FST_ERR_CTP_BODY_TOO_LARGE',
      });
    });
    const res = await a.inject({ method: 'GET', url: '/api/big' });
    expect(res.statusCode).toBe(413);
    expect(res.json().error.code).toBe('payload_too_large');
    await a.close();
  });

  it('logs a failed query without its bound parameters or the values Postgres echoes', async () => {
    const lines: string[] = [];
    const a = await app({ logStream: { write: (c) => void lines.push(c) } });
    const HASH = '$argon2id$v=19$m=19456,t=2,p=1$c2FsdHNhbHQ$aGFzaGhhc2g';
    const CIPHER = 'iv-abc:tag-def:cipher-ghi';
    const EMAIL = 'asha@brand.example';
    // What postgres.js throws: the values ride in detail, and in query/parameters (non-enumerable
    // unless debug, but set here as enumerable to be sure they are never read).
    const pg = Object.assign(new Error('duplicate key value violates unique constraint "x"'), {
      name: 'PostgresError',
      severity: 'ERROR',
      code: '23505',
      detail: `Key (lower(email))=(${EMAIL}) already exists.`,
      constraint_name: 'users_email_lower_unique',
      table_name: 'users',
      parameters: [EMAIL, HASH],
    });
    a.get('/api/boom', async () => {
      throw new DrizzleQueryError(
        'insert into "users" ("email", "password_hash", "token_enc") values ($1, $2, $3)',
        [EMAIL, HASH, CIPHER],
        pg,
      );
    });
    const res = await a.inject({ method: 'GET', url: '/api/boom' });
    expect(res.statusCode).toBe(500);
    expect(res.json().error.code).toBe('internal_error');
    await a.close();
    const out = lines.join('');
    for (const leaked of [HASH, CIPHER, EMAIL, 'argon2id', 'cipher-ghi']) {
      expect(out).not.toContain(leaked);
    }
    const logged = JSON.parse(must(lines.find((l) => l.includes('unhandled error'))));
    expect(logged.err).toMatchObject({
      type: 'DrizzleQueryError',
      sql: 'insert into "users" ("email", "password_hash", "token_enc") values ($1, $2, $3)',
      code: '23505',
      constraint: 'users_email_lower_unique',
      table: 'users',
    });
  });
});
