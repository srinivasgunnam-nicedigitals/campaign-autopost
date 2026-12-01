import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { createDb } from './index.js';

const envFile = resolve(import.meta.dirname, '../../../.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

// Falls back to the local dev stack default from .env.example.
const url = process.env.DATABASE_URL ?? 'postgres://cap:cap_dev_password@127.0.0.1:5532/cap';

const db = createDb(url);
await migrate(db, { migrationsFolder: resolve(import.meta.dirname, 'migrations') });
await db.$client.end();
console.log('migrations applied');
