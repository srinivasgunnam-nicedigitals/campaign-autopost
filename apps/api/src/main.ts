import { createDb } from '@cap/db';
import { buildApp } from './app.js';
import { loadEnv } from './env.js';
import { createEmailQueue } from './queue.js';

const env = loadEnv();
const db = createDb(env.DATABASE_URL);
const queue = createEmailQueue(env.REDIS_URL);

// Graph client and storage arrive with their own tasks.
const app = await buildApp({
  env,
  db,
  queue,
  graph: {},
  storage: {},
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
