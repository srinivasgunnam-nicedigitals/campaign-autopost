import { sql } from '@cap/db';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { buildTestApp } from './helpers/app.js';

let t: Awaited<ReturnType<typeof buildTestApp>>;
beforeAll(async () => {
  t = await buildTestApp();
});
afterAll(async () => {
  await t.teardown();
});

it('serves health on a real migrated database', async () => {
  const res = await t.app.inject({ method: 'GET', url: '/api/health' });
  expect(res.json()).toEqual({ ok: true });
  const rows = await t.app.db.execute(sql`select 1 as one`);
  expect(rows.length).toBe(1);
});
