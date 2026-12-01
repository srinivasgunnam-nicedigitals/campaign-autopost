import { withTestDb } from '@cap/db/testing';
import { buildApp } from '../../src/app.js';
import type { AppDeps } from '../../src/deps.js';
import { loadEnv } from '../../src/env.js';

export const testEnvSource = {
  DATABASE_URL: 'postgres://unused@localhost/unused',
  REDIS_URL: 'redis://localhost:6379',
  SESSION_SECRET: 'test-session-secret-test-session-secret',
  TOKEN_ENC_KEY: Buffer.alloc(32, 1).toString('base64'),
  APP_URL: 'http://localhost:3000',
  S3_ENDPOINT: 'http://localhost:9000',
  S3_PUBLIC_ENDPOINT: 'http://localhost:9000',
  S3_ACCESS_KEY: 'test',
  S3_SECRET_KEY: 'test',
  S3_BUCKET: 'cap-test',
  SMTP_URL: 'smtp://localhost:1025',
  MAIL_FROM: 'cap@example.com',
  META_GRAPH_VERSION: 'v21.0',
  META_BUSINESS_ID: '123',
};

/** App on a throwaway migrated database with fake queue/graph/storage. Call teardown() when done. */
export async function buildTestApp(overrides: Partial<AppDeps> = {}) {
  const testDb = await withTestDb();
  const env = loadEnv({ ...testEnvSource, DATABASE_URL: testDb.url });
  const app = await buildApp({
    env,
    db: testDb.db,
    queue: { enqueue: async () => {} },
    graph: {
      get: async () => ({}) as never,
      post: async () => ({}) as never,
      del: async () => {},
    },
    storage: {
      putObject: async () => {},
      presignGet: async () => 'http://localhost/x',
      deleteObject: async () => {},
    },
    logger: false,
    ...overrides,
  });
  return {
    app,
    db: testDb.db,
    async teardown() {
      await app.close();
      await testDb.teardown();
    },
  };
}
