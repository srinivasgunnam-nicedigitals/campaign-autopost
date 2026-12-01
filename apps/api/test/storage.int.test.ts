import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { loadEnv } from '../src/env.js';
import { createStorage } from '../src/storage.js';
import { testEnvSource } from './helpers/app.js';

it('puts an object and serves it via a presigned URL on the public endpoint', async () => {
  const env = loadEnv({
    ...testEnvSource,
    S3_ENDPOINT: process.env.S3_ENDPOINT ?? 'http://127.0.0.1:9200',
    S3_PUBLIC_ENDPOINT: process.env.S3_PUBLIC_ENDPOINT ?? 'http://127.0.0.1:9200',
    S3_ACCESS_KEY: process.env.S3_ACCESS_KEY ?? 'capdevminio',
    S3_SECRET_KEY: process.env.S3_SECRET_KEY ?? 'capdevminio-secret',
    S3_BUCKET: process.env.S3_BUCKET ?? 'media',
  });
  const storage = createStorage(env);
  const key = `test/${randomUUID()}.bin`;
  const bytes = Buffer.from([1, 2, 3, 4, 5, 250]);
  await storage.putObject(key, bytes, 'application/octet-stream');
  const url = await storage.presignGet(key, 60);
  expect(url.startsWith(env.S3_PUBLIC_ENDPOINT)).toBe(true);
  const res = await fetch(url);
  expect(res.status).toBe(200);
  expect(Buffer.from(await res.arrayBuffer())).toEqual(bytes);
});

it('deletes an object so its presigned URL stops serving it', async () => {
  const env = loadEnv({
    ...testEnvSource,
    S3_ENDPOINT: process.env.S3_ENDPOINT ?? 'http://127.0.0.1:9200',
    S3_PUBLIC_ENDPOINT: process.env.S3_PUBLIC_ENDPOINT ?? 'http://127.0.0.1:9200',
    S3_ACCESS_KEY: process.env.S3_ACCESS_KEY ?? 'capdevminio',
    S3_SECRET_KEY: process.env.S3_SECRET_KEY ?? 'capdevminio-secret',
    S3_BUCKET: process.env.S3_BUCKET ?? 'media',
  });
  const storage = createStorage(env);
  const key = `test/${randomUUID()}.bin`;
  await storage.putObject(key, Buffer.from([9, 9, 9]), 'application/octet-stream');
  await storage.deleteObject(key);
  const res = await fetch(await storage.presignGet(key, 60));
  expect(res.status).toBe(404);
});
