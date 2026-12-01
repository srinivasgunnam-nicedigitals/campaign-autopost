import { createDb } from '@cap/db';
import { buildApp } from './app.js';
import { loadEnv } from './env.js';
import { createGraphClient } from './meta/graph.js';
import { createEmailQueue } from './queue.js';
import { createStorage } from './storage.js';

const env = loadEnv();
const db = createDb(env.DATABASE_URL);
const queue = createEmailQueue(env.REDIS_URL);

const app = await buildApp({
  env,
  db,
  queue,
  graph: createGraphClient({ baseUrl: env.META_GRAPH_BASE_URL, version: env.META_GRAPH_VERSION }),
  storage: createStorage(env),
});

const shutdown = async () => {
  await app.close();
  await queue.close();
  await db.$client.end();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

await app.listen({ host: '0.0.0.0', port: Number(process.env.PORT ?? 3001) });
