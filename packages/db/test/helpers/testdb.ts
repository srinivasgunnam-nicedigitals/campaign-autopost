import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { createDb, type Db } from '../../src/index.js';

const repoRoot = resolve(import.meta.dirname, '../../../..');

// Same default as .env.example (local dev stack only); a real .env wins.
const DEV_DEFAULT = 'postgres://cap:cap_dev_password@127.0.0.1:5532/cap';

function readEnvValue(file: string, key: string): string | undefined {
  if (!existsSync(file)) return undefined;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && m[1] === key && m[2]) return m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  return undefined;
}

function adminUrl(): string {
  return (
    process.env.DATABASE_URL ??
    readEnvValue(resolve(repoRoot, '.env'), 'DATABASE_URL') ??
    DEV_DEFAULT
  );
}

export interface TestDb {
  db: Db;
  url: string;
  teardown(): Promise<void>;
}

/** Creates a throwaway database on the dev Postgres, migrates it, and drops it in teardown. */
export async function withTestDb(): Promise<TestDb> {
  const admin = postgres(adminUrl(), { max: 1, onnotice: () => {} });
  const name = `cap_test_${randomBytes(6).toString('hex')}`;
  await admin.unsafe(`CREATE DATABASE ${name}`);
  const url = new URL(adminUrl());
  url.pathname = `/${name}`;

  const db = createDb(url.toString());
  try {
    await migrate(db, { migrationsFolder: resolve(import.meta.dirname, '../../src/migrations') });
  } catch (err) {
    await db.$client.end();
    await admin.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin.end();
    throw err;
  }

  return {
    db,
    url: url.toString(),
    async teardown() {
      await db.$client.end();
      await admin.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      await admin.end();
    },
  };
}
